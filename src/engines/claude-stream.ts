/**
 * Reads the event stream of `claude -p --output-format stream-json --verbose` (one JSON object per line) while the run is alive.
 * The raw stream is not kept: one event can carry a whole file, which would push everything else out of the capped output.
 */
import { StringDecoder } from "node:string_decoder";
import { OUTPUT_CAP } from "./spawn.js";
import type { RunUsage } from "../store.js";
import { claudeResultUsage, createClaudeMessageUsage } from "./usage.js";
import { compact, isRecord, summarizeToolInput } from "./steps.js";

/** An unfinished line longer than this is dropped: it can only be a huge tool result, which is not shown anyway. */
const LINE_CAP = 8 * 1024 * 1024;

export interface ClaudeStream {
  stdout(b: Buffer): void;
  stderr(b: Buffer): void;
  /** The streams ended: a last line without a line break counts too. */
  end(): void;
  /** What the worker wrote and did so far, for people to read. */
  log(): string;
  /** What `--output-format text` would have printed: the final message or error, with any plain (non-event) output before it. */
  outcome(): string;
  /** Tokens and estimated cost; before the result event only what the messages so far reported. */
  usage(): RunUsage | undefined;
}

/** `root`: the run's working folder; paths inside it are shown relative to it. */
export function createClaudeStream(root?: string): ClaudeStream {
  const out = new StringDecoder("utf8");
  const err = new StringDecoder("utf8");
  let pending = "";
  let skipping = false; // inside a line that was longer than LINE_CAP
  let log = "";
  let plain = "";
  let result: string | undefined;
  let lastText = "";
  let total: RunUsage | undefined;
  const messages = createClaudeMessageUsage();

  const add = (line: string) => { log = (log && !log.endsWith("\n") ? `${log}\n${line}` : log + line).slice(-OUTPUT_CAP); };
  const addPlain = (text: string) => { plain = (plain + text).slice(-OUTPUT_CAP); };

  const onBlock = (block: unknown, nested: boolean) => {
    if (!isRecord(block)) return;
    if (block.type === "text" && typeof block.text === "string" && block.text.trim() && !nested) { // a subagent's own text is not the worker's
      lastText = block.text.trim();
      add(lastText);
    } else if (block.type === "tool_use") {
      const summary = summarizeToolInput(block.input, root);
      add(`→ ${typeof block.name === "string" && block.name ? block.name : "tool"}${summary ? ` ${summary}` : ""}`);
    } else if (block.type === "tool_result" && block.is_error === true) {
      const text = typeof block.content === "string" ? block.content
        : Array.isArray(block.content) ? block.content.map(c => (isRecord(c) && typeof c.text === "string" ? c.text : "")).join(" ") : "";
      add(`✗ ${compact(text) || "error"}`);
    }
  };

  const onLine = (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    let ev: unknown;
    if (line.startsWith("{")) try { ev = JSON.parse(line); } catch { /* not an event */ }
    if (!isRecord(ev) || typeof ev.type !== "string") {
      addPlain(`${line}\n`);
      add(line);
      return;
    }
    if (ev.type === "assistant" || ev.type === "user") {
      if (ev.type === "assistant") messages.add(ev.message);
      const content = isRecord(ev.message) ? ev.message.content : undefined;
      if (Array.isArray(content)) for (const b of content) onBlock(b, typeof ev.parent_tool_use_id === "string");
    } else if (ev.type === "result") {
      const errors = Array.isArray(ev.errors) ? ev.errors.filter(e => typeof e === "string").join("\n") : "";
      const text = (typeof ev.result === "string" ? ev.result : "").trim() || errors.trim()
        || (ev.is_error === true && typeof ev.subtype === "string" ? ev.subtype : "");
      total = claudeResultUsage(ev) ?? total; // running totals; after a crash the last one may be zeroed
      result = text; // more than one is possible: the last one ends the run
      if (text && text !== lastText) add(text);
    }
  };

  const feed = (chunk: string) => {
    const parts = chunk.split("\n");
    for (const [i, part] of parts.entries()) {
      if (!skipping) pending += part;
      if (i < parts.length - 1) {
        if (!skipping) onLine(pending);
        pending = "";
        skipping = false;
      } else if (pending.length > LINE_CAP) {
        pending = "";
        skipping = true;
      }
    }
  };

  return {
    stdout: b => feed(out.write(b)),
    stderr: b => { const s = err.write(b); addPlain(s); log = `${log && !log.endsWith("\n") ? `${log}\n` : log}${s}`.slice(-OUTPUT_CAP); },
    end: () => { feed(out.end()); if (pending && !skipping) onLine(pending); pending = ""; },
    log: () => log,
    usage: () => total ?? messages.total(),
    // without a result event (killed, crashed) the steps are all there is
    outcome: () => (result === undefined ? log : [plain.trim(), result].filter(Boolean).join("\n"))
  };
}
