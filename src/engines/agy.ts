/** Antigravity CLI adapter (`agy`). */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, promises as fs, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { read, write } from "../db/tx.js";
import { COLLAB_DIR, type ModelInfo } from "../store.js";
import { mergeEnv, runShort, spawnBuilt, type BuiltProcess } from "./spawn.js";
import { MODEL_ID_RE, RUN_TIMEOUT_S, type BuiltArgs, type EngineAdapter, type EngineStatus, type ManagerSetupState, type RunRequest, type Spawned } from "./types.js";
import { t } from "../i18n/index.js";

const MODELS_TTL_MS = 10 * 60_000;
const STATUS_TIMEOUT_MS = 30_000;
const MCP_LIST_MAX_OUT = 500_000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isMissingExe = (exe: string): boolean =>
  (path.isAbsolute(exe) || /\.(cmd|bat|exe)$/i.test(exe)) && !existsSync(exe);

export function parseModels(stdout: string): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const [id, ...rest] = line.split("\t");
    if (id && MODEL_ID_RE.test(id.trim()) && rest.length) out.push({ id: id.trim(), name: rest.join("\t").trim() });
  }
  return out;
}

export function fetchModels(): Promise<ModelInfo[]> {
  return new Promise(resolve => {
    execFile(agyPath(), ["models"], { timeout: 30_000, windowsHide: true, maxBuffer: 1_000_000 }, (err, stdout) =>
      resolve(err ? [] : parseModels(String(stdout))));
  });
}

/** Cached `agy models`; refreshes when stale (or `force`). Returns the cache if agy is unavailable. */
export async function refreshModels(actor: string, force = false): Promise<ModelInfo[]> {
  const settings = await read(st => st.settings.get());
  const fresh = settings.models.length > 0 && Date.now() - (settings.modelsAt ?? 0) < MODELS_TTL_MS;
  if (fresh && !force) return settings.models;
  const models = await fetchModels();
  if (!models.length) return settings.models;
  await write(actor, undefined, st => {
    const next = st.settings.get();
    next.models = models;
    next.modelsAt = Date.now();
    st.settings.set(next);
  });
  return models;
}

/** Maps `agy models` into an EngineStatus: at least one listed model means signed in; no detail is taken from the CLI output. */
export function parseAgyStatus(code: number | null, stdout: string, errCode?: string): EngineStatus {
  if (errCode === "ENOENT") return { state: "missing" };
  return code === 0 && parseModels(stdout).length > 0 ? { state: "ready" } : { state: "logged-out" };
}

/** Parses `agy mcp list` output: checks whether `collab` points to `indexJs` and lists legacy `collab*` entries. */
export function parseAgyMcpList(stdout: string, indexJs: string): ManagerSetupState {
  const norm = (s: string) => s.replace(/\\/g, "/").toLowerCase();
  const target = norm(indexJs);
  let state: ManagerSetupState["state"] = "missing";
  const legacy: string[] = [];
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^NAME\s+TYPE\b/i.test(line)) continue;
    const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(line);
    if (!m) continue;
    const name = m[1]!;
    const rest = m[2] ?? "";
    if (name === "collab") {
      state = target.length > 0 && norm(rest).includes(target) ? "ok" : "stale";
    } else if (name.startsWith("collab") && !legacy.includes(name)) {
      legacy.push(name);
    }
  }
  return { state, legacy };
}

/** Extracts structured_output (or non-empty response text) from `agy --output-format json` stdout; null on invalid JSON. */
export function agyInterviewResult(stdout: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(stdout); } catch { return null; }
  if (!isRecord(parsed)) return null;
  if (isRecord(parsed.structured_output)) return JSON.stringify(parsed.structured_output);
  if (typeof parsed.response === "string" && parsed.response.trim()) return parsed.response.trim();
  return null;
}

/** AGY_PATH env wins; else the default install location; else rely on PATH. */
export function agyPath(): string {
  if (process.env.AGY_PATH) return process.env.AGY_PATH;
  const exe = process.platform === "win32" ? "agy.exe" : "agy";
  const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  const local = path.join(base, "agy", "bin", exe);
  return existsSync(local) ? local : "agy";
}

export const agyEngine: EngineAdapter = {
  id: "agy",
  label: "Antigravity",
  installHint: "Antigravity'yi kurun: https://antigravity.google",
  efforts: [] as const,
  effortSep: null,
  canManage: true,
  mcp: true,
  permissions: ["edits", "sandbox", "full"] as const,
  managerCommands: "sandboxed",
  figma: false,
  defaults: {
    levels: {
      1: "gemini-4-hydrogen-low", 2: "gemini-4-hydrogen-medium", 3: "gemini-4-hydrogen-high",
      4: "gemini-4-neon-high", 5: "gemini-4-neon-xhigh", 6: "gemini-4-neon-xhigh"
    }
  },

  exe: agyPath,
  split(id: string): { model: string; effort?: string } {
    return { model: id };
  },
  join(model: string): string {
    return model;
  },
  validModel(id: string, known: ModelInfo[]): boolean {
    return MODEL_ID_RE.test(id) && (known.length === 0 || known.some(m => m.id === id));
  },

  buildArgs(req: RunRequest): BuiltArgs {
    if (req.kind === "interview") {
      if (!req.agySettings) throw new Error("agy interview requires agySettings");
      const schemaFile = path.join(COLLAB_DIR, "tmp", `agy-${randomBytes(8).toString("hex")}-schema.json`);
      return {
        args: [
          "--model", req.model, "--json-schema", schemaFile, "--output-format", "json",
          "--print-timeout", `${RUN_TIMEOUT_S}s`, "--settings", req.agySettings, "-p", req.prompt
        ],
        schemaFile
      };
    }
    if (req.kind === "manager") {
      if (!req.agySettings) throw new Error("agy manager requires agySettings");
      const full = req.permission === "full";
      return {
        args: [
          "--model", req.model, full ? "--dangerously-skip-permissions" : "--sandbox",
          "--print-timeout", `${RUN_TIMEOUT_S}s`,
          ...(full ? req.addDirs.flatMap(d => ["--add-dir", d]) : []),
          "--settings", req.agySettings, "-p", req.prompt
        ]
      };
    }
    const perm = req.permission === "full" ? ["--dangerously-skip-permissions"] : req.permission === "sandbox" ? ["--sandbox"] : ["--mode", "accept-edits"];
    return {
      args: [
        "--model", req.model, ...perm, "--print-timeout", `${RUN_TIMEOUT_S}s`,
        ...req.addDirs.flatMap(d => ["--add-dir", d]),
        ...(req.agySettings ? ["--settings", req.agySettings] : []),
        "-p", req.prompt
      ]
    };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? agyEngine;
    const interview = req.kind === "interview";
    const built = self.buildArgs(req);
    const env = mergeEnv(req.env, built.env);
    if (interview && built.schemaFile) {
      mkdirSync(path.dirname(built.schemaFile), { recursive: true });
      writeFileSync(built.schemaFile, req.schema ?? "{}", "utf8");
    }
    let p: BuiltProcess;
    try {
      p = spawnBuilt(self.exe(), built, req.cwd, interview, false, env);
    } catch (err) {
      if (built.schemaFile) try { unlinkSync(built.schemaFile); } catch { /* ignore */ }
      throw err;
    }
    const schemaFile = interview ? built.schemaFile : undefined;
    const cleaned = schemaFile
      ? new Promise<void>(resolve => {
          let started = false;
          const finish = () => {
            if (started) return;
            started = true;
            void fs.unlink(schemaFile).catch(() => undefined).then(() => resolve());
          };
          p.child.once("close", finish);
          p.child.once("error", finish);
        })
      : undefined;
    return {
      child: p.child,
      read: p.read,
      result: async () => {
        if (cleaned) await cleaned;
        return interview ? agyInterviewResult(p.stdout()) : p.read();
      }
    };
  },
  async status(): Promise<EngineStatus> {
    const exe = (this ?? agyEngine).exe();
    if (isMissingExe(exe)) return { state: "missing" };
    const r = await runShort(exe, ["models"], STATUS_TIMEOUT_MS);
    return parseAgyStatus(r.code, r.stdout, r.errCode);
  },
  loginCommand(): string[] { return []; },
  async models(force = false): Promise<ModelInfo[]> { return refreshModels("engines", force); },
  managerSetup: {
    async status(indexJs: string): Promise<ManagerSetupState> {
      const exe = agyPath();
      if (isMissingExe(exe)) return { state: "missing", legacy: [] };
      const r = await runShort(exe, ["mcp", "list"], STATUS_TIMEOUT_MS, false, MCP_LIST_MAX_OUT);
      if (r.code !== 0) return { state: "missing", legacy: [] };
      return parseAgyMcpList(r.stdout, indexJs);
    },
    async install(indexJs: string): Promise<void> {
      const exe = agyPath();
      if (isMissingExe(exe)) throw new Error(t("http.engines.agyMcpAddFailed"));
      const r = await runShort(exe, ["mcp", "add", "collab", "--", process.execPath, indexJs], STATUS_TIMEOUT_MS);
      if (r.code !== 0) throw new Error(t("http.engines.agyMcpAddFailed"));
    }
  }
};
