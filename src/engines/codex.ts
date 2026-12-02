/** OpenAI Codex headless CLI adapter (`codex exec`). */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, promises as fs, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONTEXT7_URL } from "../context7.js";
import { MODEL_ID_RE } from "../models.js";
import { COLLAB_DIR, type ModelInfo } from "../store.js";
import { OUTPUT_CAP, spawnBuilt, type BuiltProcess } from "./spawn.js";
import type { BuiltArgs, EngineAdapter, EngineStatus, McpServer, RunRequest, Spawned } from "./types.js";

/** Reasoning effort levels accepted by Codex `-c model_reasoning_effort=...`. */
export const CODEX_EFFORTS = ["low", "medium", "high", "xhigh"] as const;

/** Static catalog of current Codex base models (unlisted valid base ids are also accepted by `validModel`). */
export const CODEX_MODELS: ModelInfo[] = [
  { id: "gpt-5.5", name: "GPT-5.5" },
  { id: "gpt-5.4", name: "GPT-5.4" },
  { id: "gpt-5.3-codex", name: "GPT-5.3 Codex" },
  { id: "gpt-5.2-codex", name: "GPT-5.2 Codex" },
  { id: "gpt-5.1-codex-mini", name: "GPT-5.1 Codex Mini" }
];

const CODEX_EFFORT_RE = /^([^@]+)@(low|medium|high|xhigh)$/;
const TOML_BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const CMD_META_RE = /([()\][%!^"`<>&|;, *?])/g;
const STATUS_TIMEOUT_MS = 15_000;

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

function runStatusCheck(exe: string): Promise<EngineStatus> {
  if ((path.isAbsolute(exe) || /\.(cmd|bat|exe)$/i.test(exe)) && !existsSync(exe)) {
    return Promise.resolve({ state: "missing" });
  }
  const statusArgs = ["login", "status"];
  let bin = exe;
  let args = statusArgs;
  let verbatim = false;
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(exe)) {
    const js = resolveCodexJs(exe);
    if (js) {
      bin = process.execPath;
      args = [js, ...statusArgs];
    } else {
      bin = process.env.ComSpec ?? "cmd.exe";
      args = ["/d", "/s", "/c", buildCmdLine(exe, statusArgs)];
      verbatim = true;
    }
  }
  return new Promise(resolve => {
    const child = spawn(bin, args, {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: verbatim,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let out = "";
    let err = "";
    let done = false;
    const finish = (st: EngineStatus) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(st);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(parseCodexStatus(null, out, err));
    }, STATUS_TIMEOUT_MS);
    child.stdout!.on("data", (b: Buffer) => { if (out.length < 4096) out += b.toString("utf8"); });
    child.stderr!.on("data", (b: Buffer) => { if (err.length < 4096) err += b.toString("utf8"); });
    child.once("error", (e: NodeJS.ErrnoException) => finish(parseCodexStatus(null, out, err, e.code)));
    child.once("close", code => finish(parseCodexStatus(code, out, err)));
  });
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

  exe: codexPath,
  split: splitCodex,
  join(model: string, effort?: string): string {
    return effort ? `${model}@${effort}` : model;
  },
  validModel(id: string): boolean {
    const { model } = splitCodex(id);
    return !model.includes("@") && MODEL_ID_RE.test(model);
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
      writeFileSync(built.schemaFile, req.schema ?? "{}", "utf8");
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
            text = raw.trim() || null;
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
  async models(): Promise<ModelInfo[]> {
    return [...CODEX_MODELS];
  }
};
