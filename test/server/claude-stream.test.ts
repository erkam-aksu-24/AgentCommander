import { describe, expect, it } from "vitest";
import { createClaudeStream } from "../../src/engines/claude-stream.js";
import { claudeEngine } from "../../src/engines/claude.js";
import { classifyFailure } from "../../src/failover.js";
import type { RunRequest } from "../../src/engines/types.js";

const line = (o: object) => JSON.stringify(o) + "\n";
const assistant = (content: object[], parent: string | null = null) => line({ type: "assistant", message: { role: "assistant", content }, parent_tool_use_id: parent, session_id: "s" });
const text = (t: string, parent: string | null = null) => assistant([{ type: "text", text: t }], parent);
const tool = (name: string, input: object) => assistant([{ type: "tool_use", id: "x", name, input }]);
const toolResult = (content: unknown, is_error = false) => line({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content, is_error }] }, parent_tool_use_id: null });
const result = (o: object) => line({ type: "result", subtype: "success", is_error: false, ...o });
const INIT = line({ type: "system", subtype: "init", cwd: "/w", tools: ["Bash"], model: "m" });
const LIMIT = line({ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", rateLimitType: "seven_day" } });

function run(out: string, o: { err?: string; root?: string; size?: number } = {}) {
  const s = createClaudeStream(o.root ?? "/w");
  const b = Buffer.from(out);
  const size = o.size ?? b.length;
  for (let i = 0; i < b.length; i += size) s.stdout(b.subarray(i, i + size));
  if (o.err) s.stderr(Buffer.from(o.err));
  s.end();
  return s;
}

describe("claude event stream", () => {
  it("logs steps and messages; the outcome is the final message alone", () => {
    const s = run(INIT + text("Bakıyorum") + tool("Read", { file_path: "/w/src/a.ts" }) + toolResult("x".repeat(50_000)) + tool("Edit", { file_path: "/w/src/a.ts", old_string: "a", new_string: "b" })
      + LIMIT + text("Bitti: a.ts") + result({ result: "Bitti: a.ts" }));
    expect(s.log()).toBe("Bakıyorum\n→ Read src/a.ts\n→ Edit src/a.ts\nBitti: a.ts");
    expect(s.outcome()).toBe("Bitti: a.ts");
  });

  it("shows a step as soon as its line is complete", () => {
    const s = createClaudeStream("/w");
    const ev = tool("Bash", { command: "npm test", description: "d" });
    s.stdout(Buffer.from(ev.slice(0, 40)));
    expect(s.log()).toBe("");
    s.stdout(Buffer.from(ev.slice(40)));
    expect(s.log()).toBe("→ Bash npm test");
  });

  it("reads the same from any split, also inside a multi-byte character, and without a final line break", () => {
    const all = text("Şişli ğüö") + tool("Write", { file_path: "C:\\w\\b.ts" }) + result({ result: "çıktı" });
    const whole = run(all, { root: "C:\\w" }).log();
    expect(whole).toBe("Şişli ğüö\n→ Write b.ts\nçıktı");
    for (const size of [1, 2, 3, 7]) expect(run(all.trimEnd(), { root: "C:\\w", size }).log()).toBe(whole);
  });

  it("shows failed tool calls, and a subagent's steps but not its text", () => {
    const s = run(toolResult([{ type: "text", text: "File not\nfound" }], true) + text("alt ajan", "t1") + assistant([{ type: "tool_use", name: "Grep", input: { pattern: "foo" } }], "t1"));
    expect(s.log()).toBe("✗ File not found\n→ Grep foo");
  });

  it("still recognises quota and login errors, and is not misled by the agent's own steps", () => {
    const quota = run(text("Claude usage limit reached") + result({ is_error: true, result: "Claude usage limit reached" }));
    expect(quota.log()).toBe("Claude usage limit reached");
    expect(classifyFailure(quota.outcome())).toBe("quota");
    expect(classifyFailure(run(result({ is_error: true, result: "Invalid API key · Please run /login" })).outcome())).toBe("auth");
    expect(classifyFailure(run("", { err: "Error: not logged in\n" }).outcome())).toBe("auth"); // no event at all
    const own = run(tool("Bash", { command: "grep -r 'rate limit' src" }) + result({ subtype: "error_during_execution", is_error: true, errors: ["boom"] }));
    expect(own.log()).toContain("rate limit");
    expect(own.outcome()).toBe("boom");
    expect(classifyFailure(own.outcome())).toBeNull();
  });

  it("falls back to the steps when the run ended without a result, and names an error without text", () => {
    expect(run(tool("Bash", { command: "ls" })).outcome()).toBe("→ Bash ls");
    expect(run(result({ subtype: "error_max_turns", is_error: true })).outcome()).toBe("error_max_turns");
  });

  it("keeps plain output, survives broken lines and caps the log", () => {
    const s = run("plain warning\n{\"type\":\"assist\nnull\n" + result({ result: "ok" }), { err: "on stderr" });
    expect(s.outcome()).toContain("plain warning");
    expect(s.outcome().endsWith("ok")).toBe(true);
    expect(run(text("a".repeat(15_000)) + text("b".repeat(15_000))).log().length).toBe(20_000);
  });

  it("workers and the manager stream; interviews keep their single JSON object", () => {
    const base: RunRequest = { kind: "worker", model: "sonnet", prompt: "p", cwd: "/w", permission: "edits", addDirs: [] };
    const fmt = (kind: RunRequest["kind"]) => { const a = claudeEngine.buildArgs({ ...base, kind }).args; return a[a.indexOf("--output-format") + 1]; };
    expect(["worker", "manager", "interview"].map(k => fmt(k as RunRequest["kind"]))).toEqual(["stream-json", "stream-json", "json"]);
    expect(claudeEngine.buildArgs(base).args).toContain("--verbose"); // stream-json needs it
  });
});
