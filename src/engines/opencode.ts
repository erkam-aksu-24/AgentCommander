/** OpenCode headless CLI adapter (`opencode run --standalone --format json`). */
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { WORKER_DENY } from "../commands.js";
import { context7Server } from "../context7.js";
import type { ModelInfo } from "../store.js";
import { mergeEnv, runShort, spawnBuilt } from "./spawn.js";
import { opencodeStepParts, toUsage } from "./usage.js";
import { compact, isRecord, summarizeToolInput } from "./steps.js";
import type { BuiltArgs, EngineAdapter, EngineStatus, McpServer, RunRequest, Spawned } from "./types.js";
import { t } from "../i18n/index.js";

/** Variant / effort levels appended via `#` (e.g. `opencode/big-pickle#high`). */
export const OPENCODE_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
/** Base OpenCode model id (`<provider>/<model>`, up to 160 chars). */
export const OPENCODE_ID_RE = /^[A-Za-z0-9._~:-]+(\/[A-Za-z0-9._~:-]+)+$/;

const OPENCODE_ID_MAX = 160;
const MODELS_TIMEOUT_MS = 30_000;
const MODELS_TTL_MS = 10 * 60_000;
const MODELS_RETRY_MS = 60_000;
const MODELS_MAX_OUT = 1_000_000;
const INTERVIEW_SCHEMA_PROMPT =
  "\n\nReturn ONLY one JSON object that matches this JSON schema, with no prose and no code fences:\n";

const isValidId = (id: string): boolean => id.length <= OPENCODE_ID_MAX && OPENCODE_ID_RE.test(id);
const isMissingExe = (exe: string): boolean =>
  (path.isAbsolute(exe) || /\.(cmd|bat|exe)$/i.test(exe)) && !existsSync(exe);

/** Splits at the last `#`: "openrouter/~a/b#high" -> { model: "openrouter/~a/b", effort: "high" }. */
export function splitOpencode(id: string): { model: string; effort?: string } {
  const i = id.lastIndexOf("#");
  return i > 0 ? { model: id.slice(0, i), effort: id.slice(i + 1) } : { model: id };
}

/**
 * Finds the OpenCode binary: OPENCODE_PATH; else `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe`;
 * else `opencode.exe` on PATH; else sibling `node_modules\@opencode\cli\bin\opencode.exe` next to a PATH `opencode.cmd`;
 * else bare `"opencode"`. Arguments are injectable for tests.
 */
export function findOpencode(
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform
): string {
  if (env.OPENCODE_PATH) return env.OPENCODE_PATH;
  const win = platform === "win32";
  const p = win ? path.win32 : path.posix;
  const pathKey = Object.keys(env).find(k => k.toUpperCase() === "PATH");
  const dirs = (pathKey ? env[pathKey] ?? "" : "").split(win ? ";" : ":")
    .map(d => d.trim().replace(/^"(.*)"$/, "$1"))
    .filter(d => d && p.isAbsolute(d));
  if (!win) {
    for (const d of dirs) {
      const f = p.join(d, "opencode");
      if (exists(f)) return f;
    }
    return "opencode";
  }
  const appData = env.APPDATA ?? p.join(os.homedir(), "AppData", "Roaming");
  const npmExe = p.join(appData, "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
  if (exists(npmExe)) return npmExe;
  for (const d of dirs) {
    const exe = p.join(d, "opencode.exe");
    if (exists(exe)) return exe;
  }
  for (const d of dirs) {
    const cmd = p.join(d, "opencode.cmd");
    if (!exists(cmd)) continue;
    const sibling = p.join(d, "node_modules", "@opencode", "cli", "bin", "opencode.exe");
    if (exists(sibling)) return sibling;
  }
  return "opencode";
}

/** The OpenCode executable for this process (see findOpencode). */
export function opencodePath(): string {
  return findOpencode();
}

/** Parses `opencode models` (one id per line) into `ModelInfo` entries, skipping invalid lines. */
export function parseOpencodeModels(stdout: string): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const id = line.trim();
    if (isValidId(id)) out.push({ id, name: id });
  }
  return out;
}

/** Maps `opencode models` exit code and stdout into an EngineStatus; never exposes raw CLI text. */
export function parseOpencodeStatus(code: number | null, stdout: string, errCode?: string): EngineStatus {
  if (errCode === "ENOENT") return { state: "missing" };
  return code === 0 && parseOpencodeModels(stdout).length > 0 ? { state: "ready" } : { state: "logged-out" };
}

function toOpencodeMcp(srv: McpServer): Record<string, unknown> | null {
  if (srv.url) return { type: "remote", url: srv.url, ...(srv.headers ? { headers: srv.headers } : {}) };
  if (srv.command) {
    return {
      type: "local",
      command: [srv.command, ...(srv.args ?? [])],
      ...(srv.env ? { environment: srv.env } : {})
    };
  }
  return null;
}

const fwd = (p: string): string => p.replace(/\\/g, "/").replace(/\/+$/, "");

/** `{ base, dir, dir/** }` rules for each folder; OpenCode applies the last matching rule, so the folders override the base. */
function dirRules(base: string, dirs: string[], effect: string): Record<string, string> {
  const rules: Record<string, string> = { "*": base };
  for (const raw of dirs) {
    const d = fwd(raw);
    if (!d) continue;
    rules[d] = effect;
    rules[`${d}/**`] = effect;
  }
  return rules;
}

const externalDirRules = (addDirs: string[]) => dirRules("deny", addDirs, "allow");

/** Only the `allow` prefixes, minus the `deny` ones: OpenCode applies the last matching rule. */
function commandRules(allow: readonly string[], deny: readonly string[] = []): Record<string, string> {
  const rules: Record<string, string> = { "*": "deny" };
  for (const [list, effect] of [[allow, "allow"], [deny, "deny"]] as const) {
    for (const cmd of list) {
      rules[cmd] = effect;
      rules[`${cmd} *`] = effect;
    }
  }
  return rules;
}

/** Builds the per-run JSON object passed via `OPENCODE_CONFIG_CONTENT` (takes effect with `--standalone`). */
export function opencodeConfig(req: RunRequest): Record<string, unknown> {
  if (req.kind === "interview") return { permission: { "*": "deny" } };
  let permission: Record<string, unknown>;
  if (req.kind === "manager") {
    const bash = commandRules(req.managerCommands ?? []);
    // read-only folders are reachable (external_directory) but not editable
    const readDirs = req.readDirs ?? [];
    const edit = readDirs.length ? dirRules("allow", readDirs, "deny") : "allow";
    permission = { edit, bash, external_directory: externalDirRules([...req.addDirs, ...readDirs]), question: "deny" };
  } else if (req.permission === "full") {
    permission = { edit: "allow", bash: "allow", question: "deny" };
  } else {
    const commands = req.permission === "sandbox" ? req.workerCommands ?? [] : [];
    permission = {
      edit: "allow",
      bash: commands.length ? commandRules(commands, WORKER_DENY) : "deny",
      external_directory: externalDirRules(req.addDirs),
      webfetch: "deny",
      websearch: "deny",
      question: "deny"
    };
  }
  const mcp: Record<string, Record<string, unknown>> = {};
  if (req.mcp?.servers) {
    for (const [name, srv] of Object.entries(req.mcp.servers)) {
      const entry = toOpencodeMcp(srv);
      if (entry) mcp[name] = entry;
    }
  }
  if (req.kind === "worker" && req.ctx7 && !mcp.context7) {
    const entry = toOpencodeMcp(context7Server());
    if (entry) mcp.context7 = entry;
  }
  return Object.keys(mcp).length ? { permission, mcp } : { permission };
}

function extractText(ev: Record<string, unknown>): string | null {
  if (isRecord(ev.part) && typeof ev.part.text === "string") return ev.part.text;
  if (typeof ev.text === "string") return ev.text;
  return null;
}

function extractError(ev: Record<string, unknown>): string {
  const err = ev.error;
  if (typeof err === "string") return err.trim();
  if (isRecord(err)) {
    for (const v of [err.message, isRecord(err.data) ? err.data.message : undefined, err.name, err.type]) {
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return typeof ev.message === "string" ? ev.message.trim() : "";
}

const isCutJsonFragment = (s: string): boolean =>
  s.endsWith("}") || /^[",:\]}]/.test(s) || /"\s*:\s*[{"[]/.test(s);

/** Renders an OpenCode JSONL event stream (with optional plain stderr and a possibly cut first line) for the live view. */
export function renderOpencodeEvents(jsonl: string): string {
  const rawLines = jsonl.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("{")) {
      let parsed: unknown;
      try { parsed = JSON.parse(trimmed); } catch { continue; }
      if (!isRecord(parsed)) continue;
      if (parsed.type === "text") {
        const text = extractText(parsed);
        if (text) out.push(text.replace(/\r?\n$/, ""));
      } else if (parsed.type === "tool_use") {
        const part = isRecord(parsed.part) ? parsed.part : parsed;
        const tool = typeof part.tool === "string" && part.tool.trim() ? part.tool.trim() : "tool";
        const state = isRecord(part.state) ? part.state : undefined;
        const summary = summarizeToolInput(state?.input);
        const head = summary ? `→ ${tool} ${summary}` : `→ ${tool}`;
        if (state?.status === "error") {
          const errText = typeof state.error === "string"
            ? compact(state.error)
            : isRecord(state.error) && typeof state.error.message === "string"
              ? compact(state.error.message)
              : "";
          out.push(errText ? `${head} — Hata: ${errText}` : `${head} (hata)`);
        } else {
          out.push(head);
        }
      } else if (parsed.type === "error") {
        const msg = extractError(parsed);
        if (msg) out.push(`Hata: ${msg}`);
      }
      continue;
    }
    if (i === 0 && isCutJsonFragment(trimmed)) continue;
    out.push(raw.trimEnd());
  }
  return out.join("\n");
}

function createOpencodeTextTracker() {
  let cur: string[] = [];
  let last: string[] = [];
  let pending = "";
  const used = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 };
  const feedLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;
    let parsed: unknown;
    try { parsed = JSON.parse(trimmed); } catch { return; }
    if (!isRecord(parsed)) return;
    if (parsed.type === "step_start" || parsed.type === "step_finish") {
      cur = [];
      if (parsed.type === "step_finish") {
        const step = opencodeStepParts(parsed);
        for (const k of Object.keys(used) as (keyof typeof used)[]) used[k] += step[k] ?? 0;
      }
    } else if (parsed.type === "text") {
      const text = extractText(parsed);
      if (text !== null) {
        cur.push(text);
        if (cur.join("").trim()) last = cur;
      }
    }
  };
  return {
    push(chunk: string) {
      if (!chunk) return;
      const nl = chunk.indexOf("\n");
      if (nl === -1) {
        pending += chunk;
        return;
      }
      feedLine(pending + chunk.slice(0, nl));
      let start = nl + 1;
      while (true) {
        const next = chunk.indexOf("\n", start);
        if (next === -1) {
          pending = chunk.slice(start);
          return;
        }
        feedLine(chunk.slice(start, next));
        start = next + 1;
      }
    },
    flush() {
      if (!pending) return;
      const rest = pending;
      pending = "";
      feedLine(rest);
    },
    text(): string | null {
      const joined = last.join("").trim();
      return joined || null;
    },
    usage: () => toUsage(used)
  };
}

/** Concatenates the `text` parts from the last step that produced text, or null if none. */
export function finalOpencodeText(jsonl: string): string | null {
  const tracker = createOpencodeTextTracker();
  tracker.push(jsonl);
  tracker.flush();
  return tracker.text();
}

let modelsCache: { exe: string; at: number; models: ModelInfo[] } | null = null;
let modelsFailed: { exe: string; at: number } | null = null;
const modelsInFlight = new Map<string, Promise<ModelInfo[]>>();

async function fetchOpencodeModels(exe: string): Promise<ModelInfo[]> {
  const r = await runShort(exe, ["models"], MODELS_TIMEOUT_MS, false, MODELS_MAX_OUT);
  const parsed = r.code === 0 ? parseOpencodeModels(r.stdout) : [];
  if (parsed.length) {
    modelsCache = { exe, at: Date.now(), models: parsed };
    if (modelsFailed?.exe === exe) modelsFailed = null;
    return parsed;
  }
  modelsFailed = { exe, at: Date.now() };
  return modelsCache?.exe === exe ? modelsCache.models : [];
}

export const opencodeEngine: EngineAdapter = {
  id: "opencode",
  label: "OpenCode",
  installHint: "npm i -g @opencode/cli",
  efforts: OPENCODE_EFFORTS,
  effortSep: "#",
  quotaScope: "provider", // ids are "<provider>/<model>": an Anthropic quota error says nothing about OpenAI or Google
  canManage: true,
  mcp: true,
  permissions: ["edits", "full"] as const,
  managerCommands: "enforced",
  figma: false,
  get managerNote() { return t("http.engines.opencodeManagerNote"); },

  exe: opencodePath,
  split: splitOpencode,
  join(model: string, effort?: string): string {
    return effort ? `${model}#${effort}` : model;
  },
  validModel(id: string, known: ModelInfo[]): boolean {
    const { model, effort } = splitOpencode(id);
    if (!isValidId(model)) return false;
    if (effort !== undefined && !(OPENCODE_EFFORTS as readonly string[]).includes(effort)) return false;
    return known.length === 0 || known.some(m => m.id === model);
  },

  buildArgs(req: RunRequest): BuiltArgs {
    const stdin = req.kind === "interview"
      ? `${req.prompt}${INTERVIEW_SCHEMA_PROMPT}${req.schema ?? "{}"}`
      : req.prompt;
    return {
      args: ["run", "--standalone", "--format", "json", "-m", req.model, "--auto"],
      stdin,
      env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfig(req)) }
    };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? opencodeEngine;
    const built = self.buildArgs(req);
    const p = spawnBuilt(self.exe(), built, req.cwd, false, false, mergeEnv(req.env, built.env));
    const tracker = createOpencodeTextTracker();
    const decoder = new StringDecoder("utf8");
    p.child.stdout!.on("data", (b: Buffer) => tracker.push(decoder.write(b)));
    p.child.stdout!.on("end", () => {
      tracker.push(decoder.end());
      tracker.flush();
    });
    const read = () => renderOpencodeEvents(p.read());
    return {
      child: p.child,
      read,
      result: async () => tracker.text() ?? read(),
      usage: tracker.usage
    };
  },

  async status(): Promise<EngineStatus> {
    const exe = (this ?? opencodeEngine).exe();
    if (isMissingExe(exe)) return { state: "missing" };
    const r = await runShort(exe, ["models"], MODELS_TIMEOUT_MS, false, MODELS_MAX_OUT);
    return parseOpencodeStatus(r.code, r.stdout, r.errCode);
  },
  loginCommand(): string[] {
    return ["auth", "login"];
  },
  async models(force = false): Promise<ModelInfo[]> {
    const exe = (this ?? opencodeEngine).exe();
    if (isMissingExe(exe)) return [];
    if (!force) {
      const hit = modelsCache?.exe === exe ? modelsCache : null;
      if (hit && Date.now() - hit.at < MODELS_TTL_MS) return [...hit.models];
      if (modelsFailed?.exe === exe && Date.now() - modelsFailed.at < MODELS_RETRY_MS) return hit ? [...hit.models] : [];
      const pending = modelsInFlight.get(exe);
      if (pending) return [...await pending];
    }
    const fetching = fetchOpencodeModels(exe).finally(() => {
      if (modelsInFlight.get(exe) === fetching) modelsInFlight.delete(exe);
    });
    modelsInFlight.set(exe, fetching);
    return [...await fetching];
  }
};
