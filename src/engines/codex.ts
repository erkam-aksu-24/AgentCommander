/** OpenAI Codex headless CLI adapter (`codex exec`). */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, promises as fs, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONTEXT7_URL } from "../context7.js";
import { COLLAB_DIR, type ModelInfo } from "../store.js";
import { mergeEnv, runShort, spawnBuilt, type BuiltProcess } from "./spawn.js";
import { codexUsage } from "./usage.js";
import { MODEL_ID_RE, type BuiltArgs, type EngineAdapter, type EngineStatus, type McpServer, type RunRequest, type Spawned } from "./types.js";
import { t } from "../i18n/index.js";

/** Reasoning effort levels accepted by Codex `-c model_reasoning_effort=...`. */
export const CODEX_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const CODEX_EFFORT_RE = /^([^@]+)@(low|medium|high|xhigh|max)$/;
const TOML_BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const CMD_META_RE = /([()\][%!^"`<>&|;, *?])/g;
const STATUS_TIMEOUT_MS = 15_000;
const MODELS_TIMEOUT_MS = 15_000;
const MODELS_TTL_MS = 10 * 60_000;
const MODELS_RETRY_MS = 60_000;
const MODELS_MAX_OUT = 4 * 1024 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function deepClone(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(deepClone);
  if (isRecord(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = deepClone(val);
    return out;
  }
  return v;
}

function makeNullable(prop: unknown): unknown {
  if (!isRecord(prop)) return prop;
  const out = { ...prop };
  if (typeof out.type === "string") {
    if (out.type !== "null") out.type = [out.type, "null"];
  } else if (Array.isArray(out.type)) {
    out.type = out.type.includes("null") ? [...out.type] : [...out.type, "null"];
  }
  if (Array.isArray(out.enum)) {
    out.enum = out.enum.includes(null) ? [...out.enum] : [...out.enum, null];
  }
  return out;
}

/** Adapts a JSON schema to OpenAI strict mode: additionalProperties:false, all properties required, optional properties nullable. */
export function toStrictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(deepClone);
  if (!isRecord(schema)) return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "items") {
      out.items = Array.isArray(v) ? v.map(toStrictSchema) : toStrictSchema(v);
    } else if (k === "properties" && isRecord(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v)) props[pk] = toStrictSchema(pv);
      out.properties = props;
    } else {
      out[k] = deepClone(v);
    }
  }
  const isObj = out.type === "object" || (Array.isArray(out.type) && out.type.includes("object"));
  if (isObj && isRecord(out.properties)) {
    const origReq = new Set(Array.isArray(schema.required) ? schema.required.filter((x): x is string => typeof x === "string") : []);
    const props = out.properties;
    const keys = Object.keys(props);
    for (const key of keys) {
      if (!origReq.has(key)) props[key] = makeNullable(props[key]);
    }
    out.additionalProperties = false;
    out.required = keys;
  }
  return out;
}

/** Deep-copies a JSON value while dropping object keys whose value is `null` (array elements stay intact). */
export function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNulls);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === null) continue;
      out[k] = stripNulls(v);
    }
    return out;
  }
  return value;
}

function strictSchemaText(raw?: string): string {
  if (raw === undefined) return "{}";
  try {
    return JSON.stringify(toStrictSchema(JSON.parse(raw)));
  } catch {
    return raw;
  }
}

function cleanInterviewOutput(text: string): string {
  try {
    return JSON.stringify(stripNulls(JSON.parse(text)));
  } catch {
    return text;
  }
}

/** "gpt-5.5@high" -> { model: "gpt-5.5", effort: "high" }; bare id -> { model: id }. */
export function splitCodex(id: string): { model: string; effort?: string } {
  const m = CODEX_EFFORT_RE.exec(id);
  return m ? { model: m[1]!, effort: m[2]! } : { model: id };
}

/** Encodes a string as a TOML basic string using JSON escaping (plus DEL U+007F). */
export function tomlString(s: string): string {
  return JSON.stringify(s).replace(/\x7f/g, "\\u007f");
}

const tomlKey = (k: string): string => (TOML_BARE_KEY_RE.test(k) ? k : tomlString(k));

function pushMcpArgs(args: string[], name: string, srv: McpServer): void {
  const prefix = `mcp_servers.${tomlKey(name)}`;
  if (srv.command) args.push("-c", `${prefix}.command=${tomlString(srv.command)}`);
  if (srv.args?.length) args.push("-c", `${prefix}.args=[${srv.args.map(tomlString).join(",")}]`);
  if (srv.env) {
    const entries = Object.entries(srv.env);
    if (entries.length) {
      const pairs = entries.map(([k, v]) => `${tomlKey(k)}=${tomlString(v)}`).join(",");
      args.push("-c", `${prefix}.env={${pairs}}`);
    }
  }
  if (srv.url) args.push("-c", `${prefix}.url=${tomlString(srv.url)}`);
}

/**
 * Finds the codex launcher: CODEX_PATH; else npm's global folder (Windows: %APPDATA%\npm\codex.cmd); else the first match on PATH
 * (Windows: codex.exe / codex.cmd in PATHEXT order, because a spawn without a shell never finds a .cmd shim by itself; elsewhere:
 * codex), so nvm, fnm, Scoop or a custom npm prefix are found too; else the bare name "codex". Arguments are injectable for tests.
 */
export function findCodex(
  env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync, platform: NodeJS.Platform = process.platform
): string {
  if (env.CODEX_PATH) return env.CODEX_PATH;
  const win = platform === "win32";
  const p = win ? path.win32 : path.posix;
  const found: string[] = win ? [p.join(env.APPDATA ?? p.join(os.homedir(), "AppData", "Roaming"), "npm", "codex.cmd")] : [];
  const pathKey = Object.keys(env).find(k => k.toUpperCase() === "PATH");
  const dirs = (pathKey ? env[pathKey] ?? "" : "").split(win ? ";" : ":")
    .map(d => d.trim().replace(/^"(.*)"$/, "$1"))
    .filter(d => d && p.isAbsolute(d));
  const exts = win ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").map(e => e.trim().toLowerCase()).filter(e => e === ".exe" || e === ".cmd") : [""];
  for (const d of dirs) for (const e of exts) found.push(p.join(d, "codex" + e));
  return found.find(f => exists(f)) ?? "codex";
}

/** The codex launcher for this process (see findCodex). */
export function codexPath(): string {
  return findCodex();
}

/** Resolves the @openai/codex JS entry next to a Windows npm .cmd shim, or null if absent. */
export function resolveCodexJs(exe: string): string | null {
  if (!/\.(cmd|bat)$/i.test(exe)) return null;
  const js = path.join(path.dirname(exe), "node_modules", "@openai", "codex", "bin", "codex.js");
  return existsSync(js) ? js : null;
}

function escapeCmdArg(arg: string): string {
  let s = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"').replace(/(?=(\\+?)?)\1$/, "$1$1");
  s = `"${s}"`;
  return s.replace(CMD_META_RE, "^$1").replace(CMD_META_RE, "^$1");
}

/** Builds a cmd.exe /d /s /c command line for a .cmd/.bat shim with double-escaped metacharacters. */
export function buildCmdLine(exe: string, args: string[]): string {
  const cmd = exe.replace(CMD_META_RE, "^$1");
  return `"${cmd}${args.length ? " " + args.map(escapeCmdArg).join(" ") : ""}"`;
}

/** How to start `exe args` without a shell: a Windows .cmd/.bat shim runs as node + its codex.js entry, else via cmd.exe /d /s /c. */
function codexCommand(exe: string, args: string[]): { bin: string; args: string[]; verbatim: boolean } {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(exe)) {
    const js = resolveCodexJs(exe);
    if (js) return { bin: process.execPath, args: [js, ...args], verbatim: false };
    return { bin: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", buildCmdLine(exe, args)], verbatim: true };
  }
  return { bin: exe, args, verbatim: false };
}

function spawnCodex(exe: string, built: BuiltArgs, cwd: string, env?: Record<string, string>): BuiltProcess {
  const c = codexCommand(exe, built.args);
  return spawnBuilt(c.bin, { ...built, args: c.args }, cwd, false, c.verbatim, env);
}

/** Fixed UI strings for known `codex login status` lines. Raw CLI text is never exposed (it can carry a key fragment). */
function codexLoginDetail(line: string): string | undefined {
  if (/^Logged in using ChatGPT/i.test(line)) return t("http.engines.codexChatGpt");
  if (/^API key configured/i.test(line)) return t("http.engines.codexApiKey");
  if (/^Logged in using (access token|personal access token|workload identity|Amazon Bedrock)/i.test(line)) return t("http.engines.codexLoggedIn");
  return undefined;
}

/** Maps `codex login status` exit code and output into an EngineStatus. */
export function parseCodexStatus(code: number | null, stdout: string, stderr: string, errCode?: string): EngineStatus {
  if (errCode === "ENOENT") return { state: "missing" };
  const line = `${stdout}\n${stderr}`.split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? "";
  const detail = codexLoginDetail(line);
  if (code === 0) return detail ? { state: "ready", detail } : { state: "ready" };
  return { state: "logged-out" };
}

/** Parses `codex debug models` JSON into visible `ModelInfo` entries; never throws. */
export function parseCodexModels(stdout: string): ModelInfo[] {
  let parsed: unknown;
  try { parsed = JSON.parse(stdout); } catch { return []; }
  const list = parsed && typeof parsed === "object" ? (parsed as { models?: unknown }).models : undefined;
  if (!Array.isArray(list)) return [];
  const out: ModelInfo[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { slug, display_name, visibility } = item as { slug?: unknown; display_name?: unknown; visibility?: unknown };
    if (visibility !== "list" || typeof slug !== "string" || slug.includes("@") || !MODEL_ID_RE.test(slug)) continue;
    const name = typeof display_name === "string" && display_name.trim() ? display_name.trim() : slug;
    out.push({ id: slug, name });
  }
  return out;
}

/** Resolves a short Codex subcommand for `runShort` (see codexCommand); null if exe is missing. */
function resolveShortCmd(exe: string, subArgs: string[]): { bin: string; args: string[]; verbatim: boolean } | null {
  if ((path.isAbsolute(exe) || /\.(cmd|bat|exe)$/i.test(exe)) && !existsSync(exe)) return null;
  return codexCommand(exe, subArgs);
}

function runStatusCheck(exe: string): Promise<EngineStatus> {
  const cmd = resolveShortCmd(exe, ["login", "status"]);
  if (!cmd) return Promise.resolve({ state: "missing" });
  return runShort(cmd.bin, cmd.args, STATUS_TIMEOUT_MS, cmd.verbatim)
    .then(r => parseCodexStatus(r.code, r.stdout, r.stderr, r.errCode));
}

let modelsCache: { exe: string; at: number; models: ModelInfo[] } | null = null;
let modelsFailed: { exe: string; at: number } | null = null; // last failed fetch: no retry for MODELS_RETRY_MS
const modelsInFlight = new Map<string, Promise<ModelInfo[]>>();

/** Runs `codex debug models` once; a failure (spawn error, non-zero exit, nothing parsable) returns the last good list or []. */
async function fetchCodexModels(exe: string, cmd: { bin: string; args: string[]; verbatim: boolean }): Promise<ModelInfo[]> {
  const r = await runShort(cmd.bin, cmd.args, MODELS_TIMEOUT_MS, cmd.verbatim, MODELS_MAX_OUT);
  const parsed = r.code === 0 ? parseCodexModels(r.stdout) : [];
  if (parsed.length) {
    modelsCache = { exe, at: Date.now(), models: parsed };
    if (modelsFailed?.exe === exe) modelsFailed = null;
    return parsed;
  }
  modelsFailed = { exe, at: Date.now() };
  return modelsCache?.exe === exe ? modelsCache.models : [];
}

export const codexEngine: EngineAdapter = {
  id: "codex",
  label: "Codex",
  installHint: "npm i -g @openai/codex",
  efforts: CODEX_EFFORTS,
  effortSep: "@",
  canManage: true,
  mcp: true,
  permissions: ["edits", "sandbox", "full"] as const,
  managerCommands: "sandboxed",
  figma: false,

  exe: codexPath,
  split: splitCodex,
  join(model: string, effort?: string): string {
    return effort ? `${model}@${effort}` : model;
  },
  validModel(id: string, known: ModelInfo[]): boolean {
    const { model, effort } = splitCodex(id);
    if (model.includes("@") || !MODEL_ID_RE.test(model)) return false;
    if (effort !== undefined && !(CODEX_EFFORTS as readonly string[]).includes(effort)) return false;
    return known.length === 0 || known.some(m => m.id === model);
  },

  buildArgs(req: RunRequest): BuiltArgs {
    const { model, effort } = splitCodex(req.model);
    const args = [
      "exec", "--model", model,
      ...(effort ? ["-c", `model_reasoning_effort=${tomlString(effort)}`] : []),
      "--ephemeral", "--skip-git-repo-check",
      ...req.addDirs.flatMap(d => ["--add-dir", d])
    ];
    if (req.kind === "interview") {
      args.push("-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"'); // discovery is Q&A only, whatever the permission
    } else if (req.permission === "full") {
      args.push("--dangerously-bypass-approvals-and-sandbox");
    } else {
      args.push("-c", 'sandbox_mode="workspace-write"', "-c", 'approval_policy="never"');
    }
    if (req.kind !== "interview") {
      if (req.mcp?.servers) {
        for (const [name, srv] of Object.entries(req.mcp.servers)) pushMcpArgs(args, name, srv);
      }
      if (req.kind === "worker" && req.ctx7 && !req.mcp?.servers?.context7) {
        args.push("-c", `mcp_servers.context7.url=${tomlString(CONTEXT7_URL)}`);
      }
    }
    // Every run writes its final message to a temp file (-o); an interview also gets its JSON schema file.
    const tmpDir = path.join(COLLAB_DIR, "tmp");
    const id = randomBytes(8).toString("hex");
    const interview = req.kind === "interview";
    const outFile = path.join(tmpDir, `codex-${id}-out.${interview ? "json" : "txt"}`);
    const schemaFile = interview ? path.join(tmpDir, `codex-${id}-schema.json`) : undefined;
    if (schemaFile) args.push("--output-schema", schemaFile);
    args.push("-o", outFile, "-");
    return { args, stdin: req.prompt, ...(schemaFile ? { schemaFile } : {}), outFile };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? codexEngine;
    const interview = req.kind === "interview";
    const built = self.buildArgs(req);
    const env = mergeEnv(req.env, built.env);
    if (built.outFile) mkdirSync(path.dirname(built.outFile), { recursive: true });
    if (interview && built.schemaFile) {
      mkdirSync(path.dirname(built.schemaFile), { recursive: true });
      writeFileSync(built.schemaFile, strictSchemaText(req.schema), "utf8");
    }
    let p: BuiltProcess;
    try {
      p = spawnCodex(self.exe(), built, req.cwd, env);
    } catch (err) {
      if (built.schemaFile) try { unlinkSync(built.schemaFile); } catch { /* ignore */ }
      throw err;
    }
    // Once the process is gone: read the final message (-o, trimmed; null if missing or empty) and remove the temp files.
    const readAndClean = async (): Promise<string | null> => {
      let text: string | null = null;
      if (built.outFile) {
        try { text = (await fs.readFile(built.outFile, "utf8")).trim() || null; } catch { /* missing or unreadable */ }
      }
      await Promise.all([built.outFile, built.schemaFile].map(f => (f ? fs.unlink(f).catch(() => undefined) : undefined)));
      return text;
    };
    const finalText = new Promise<string | null>(resolve => {
      let started = false;
      const finish = () => {
        if (started) return;
        started = true;
        void readAndClean().then(resolve);
      };
      p.child.once("close", finish);
      p.child.once("error", finish);
    });
    return {
      child: p.child,
      read: p.read,
      usage: () => codexUsage(p.read()),
      // interview: the schema JSON (nulls stripped) or null; other runs: the final message, else the output tail
      result: async () => {
        const text = await finalText;
        if (interview) return text === null ? null : cleanInterviewOutput(text);
        return text ?? p.read();
      }
    };
  },

  status(): Promise<EngineStatus> {
    const self = this ?? codexEngine;
    return runStatusCheck(self.exe());
  },
  loginCommand(): string[] {
    return ["login"];
  },
  /**
   * `codex debug models`, cached 10 min per exe. Concurrent calls share one process; after a failed fetch the last good list (or [])
   * is returned for 60 s without a new process. `force` bypasses the cache, the 60 s wait and a fetch already in flight.
   */
  async models(force = false): Promise<ModelInfo[]> {
    const exe = (this ?? codexEngine).exe();
    const cmd = resolveShortCmd(exe, ["debug", "models"]);
    if (!cmd) return [];
    if (!force) {
      const hit = modelsCache?.exe === exe ? modelsCache : null;
      if (hit && Date.now() - hit.at < MODELS_TTL_MS) return [...hit.models];
      if (modelsFailed?.exe === exe && Date.now() - modelsFailed.at < MODELS_RETRY_MS) return hit ? [...hit.models] : [];
      const pending = modelsInFlight.get(exe);
      if (pending) return [...await pending];
    }
    const fetching = fetchCodexModels(exe, cmd).finally(() => {
      if (modelsInFlight.get(exe) === fetching) modelsInFlight.delete(exe);
    });
    modelsInFlight.set(exe, fetching);
    return [...await fetching];
  }
};
