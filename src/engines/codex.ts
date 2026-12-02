/** OpenAI Codex headless CLI adapter (`codex exec`). */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, promises as fs, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONTEXT7_URL } from "../context7.js";
import { COLLAB_DIR, type ModelInfo } from "../store.js";
import { OUTPUT_CAP, runShort, spawnBuilt, type BuiltProcess } from "./spawn.js";
import { MODEL_ID_RE, type BuiltArgs, type EngineAdapter, type EngineStatus, type McpServer, type RunRequest, type Spawned } from "./types.js";

/** Reasoning effort levels accepted by Codex `-c model_reasoning_effort=...`. */
export const CODEX_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const CODEX_EFFORT_RE = /^([^@]+)@(low|medium|high|xhigh|max)$/;
const TOML_BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const CMD_META_RE = /([()\][%!^"`<>&|;, *?])/g;
const STATUS_TIMEOUT_MS = 15_000;
const MODELS_TIMEOUT_MS = 15_000;
const MODELS_TTL_MS = 10 * 60_000;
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

/** CODEX_PATH env wins; else %APPDATA%\npm\codex.cmd on Windows; else rely on PATH. */
export function codexPath(): string {
  if (process.env.CODEX_PATH) return process.env.CODEX_PATH;
  if (process.platform === "win32") {
    const base = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    const local = path.join(base, "npm", "codex.cmd");
    if (existsSync(local)) return local;
  }
  return "codex";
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

/** Spawns a Windows .cmd/.bat shim via cmd.exe /d /s /c when no sibling codex.js entry exists. */
function spawnCmd(exe: string, built: BuiltArgs, cwd: string): BuiltProcess {
  const child = spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", buildCmdLine(exe, built.args)], {
    cwd,
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments: true,
    stdio: [built.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"]
  });
  if (built.stdin !== undefined) {
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(built.stdin, "utf8");
  }
  let tail = "";
  const onData = (b: Buffer) => { tail = (tail + b.toString("utf8")).slice(-OUTPUT_CAP); };
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);
  return { child, read: () => tail, stdout: () => "" };
}

function spawnCodex(exe: string, built: BuiltArgs, cwd: string): BuiltProcess {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(exe)) {
    const js = resolveCodexJs(exe);
    if (js) return spawnBuilt(process.execPath, { ...built, args: [js, ...built.args] }, cwd, false);
    return spawnCmd(exe, built, cwd);
  }
  return spawnBuilt(exe, built, cwd, false);
}

/** Fixed UI strings for known `codex login status` lines. Raw CLI text is never exposed (it can carry a key fragment). */
function codexLoginDetail(line: string): string | undefined {
  if (/^Logged in using ChatGPT/i.test(line)) return "ChatGPT hesabıyla giriş yapılmış";
  if (/^API key configured/i.test(line)) return "API anahtarıyla giriş yapılmış";
  if (/^Logged in using (access token|personal access token|workload identity|Amazon Bedrock)/i.test(line)) return "Giriş yapılmış";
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

/** Resolves a short Codex subcommand for `runShort` (Windows `.cmd` shim -> node codex.js, else cmd.exe /d /s /c); null if exe is missing. */
function resolveShortCmd(exe: string, subArgs: string[]): { bin: string; args: string[]; verbatim: boolean } | null {
  if ((path.isAbsolute(exe) || /\.(cmd|bat|exe)$/i.test(exe)) && !existsSync(exe)) return null;
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(exe)) {
    const js = resolveCodexJs(exe);
    if (js) return { bin: process.execPath, args: [js, ...subArgs], verbatim: false };
    return { bin: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", buildCmdLine(exe, subArgs)], verbatim: true };
  }
  return { bin: exe, args: subArgs, verbatim: false };
}

function runStatusCheck(exe: string): Promise<EngineStatus> {
  const cmd = resolveShortCmd(exe, ["login", "status"]);
  if (!cmd) return Promise.resolve({ state: "missing" });
  return runShort(cmd.bin, cmd.args, STATUS_TIMEOUT_MS, cmd.verbatim)
    .then(r => parseCodexStatus(r.code, r.stdout, r.stderr, r.errCode));
}

let modelsCache: { exe: string; at: number; models: ModelInfo[] } | null = null;

export const codexEngine: EngineAdapter = {
  id: "codex",
  label: "Codex",
  installHint: "npm i -g @openai/codex",
  efforts: CODEX_EFFORTS,
  effortSep: "@",
  canManage: true,
  mcp: true,
  permissions: ["edits", "sandbox", "full"] as const,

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
    if (req.permission === "full") {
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
    let schemaFile: string | undefined;
    let outFile: string | undefined;
    if (req.kind === "interview") {
      const tmpDir = path.join(COLLAB_DIR, "tmp");
      const id = randomBytes(8).toString("hex");
      schemaFile = path.join(tmpDir, `codex-${id}-schema.json`);
      outFile = path.join(tmpDir, `codex-${id}-out.json`);
      args.push("--output-schema", schemaFile, "-o", outFile);
    }
    args.push("-");
    return { args, stdin: req.prompt, ...(schemaFile ? { schemaFile } : {}), ...(outFile ? { outFile } : {}) };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? codexEngine;
    const interview = req.kind === "interview";
    const built = self.buildArgs(req);
    if (interview && built.schemaFile) {
      mkdirSync(path.dirname(built.schemaFile), { recursive: true });
      writeFileSync(built.schemaFile, strictSchemaText(req.schema), "utf8");
    }
    if (interview && built.outFile) {
      mkdirSync(path.dirname(built.outFile), { recursive: true });
    }
    let p: BuiltProcess;
    try {
      p = spawnCodex(self.exe(), built, req.cwd);
    } catch (err) {
      if (built.schemaFile) try { unlinkSync(built.schemaFile); } catch { /* ignore */ }
      throw err;
    }
    let finalize: Promise<string | null> | null = null;
    if (interview) {
      const readAndClean = async (): Promise<string | null> => {
        let text: string | null = null;
        if (built.outFile) {
          try {
            const raw = await fs.readFile(built.outFile, "utf8");
            const trimmed = raw.trim();
            text = trimmed ? cleanInterviewOutput(trimmed) : null;
          } catch { /* missing or unreadable */ }
        }
        await Promise.all([
          built.outFile ? fs.unlink(built.outFile).catch(() => undefined) : Promise.resolve(),
          built.schemaFile ? fs.unlink(built.schemaFile).catch(() => undefined) : Promise.resolve()
        ]);
        return text;
      };
      finalize = new Promise<string | null>(resolve => {
        let started = false;
        const finish = () => {
          if (started) return;
          started = true;
          void readAndClean().then(resolve);
        };
        p.child.once("close", finish);
        p.child.once("error", finish);
      });
    }
    return {
      child: p.child,
      read: p.read,
      result: async () => (finalize ? await finalize : p.read())
    };
  },

  status(): Promise<EngineStatus> {
    const self = this ?? codexEngine;
    return runStatusCheck(self.exe());
  },
  loginCommand(): string[] {
    return ["login"];
  },
  async models(force = false): Promise<ModelInfo[]> {
    const exe = (this ?? codexEngine).exe();
    const cmd = resolveShortCmd(exe, ["debug", "models"]);
    if (!cmd) return [];
    const hit = modelsCache && modelsCache.exe === exe ? modelsCache : null;
    if (hit && !force && Date.now() - hit.at < MODELS_TTL_MS) return [...hit.models];
    const r = await runShort(cmd.bin, cmd.args, MODELS_TIMEOUT_MS, cmd.verbatim, MODELS_MAX_OUT);
    if (r.errCode === "ENOENT") return [];
    const parsed = r.code === 0 ? parseCodexModels(r.stdout) : [];
    if (parsed.length) {
      modelsCache = { exe, at: Date.now(), models: parsed };
      return [...parsed];
    }
    return hit ? [...hit.models] : [];
  }
};
