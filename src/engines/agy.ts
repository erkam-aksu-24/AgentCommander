/** Antigravity CLI adapter (`agy`). */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { read, write } from "../db/tx.js";
import type { ModelInfo } from "../store.js";
import { runShort, spawnBuilt } from "./spawn.js";
import { MODEL_ID_RE, RUN_TIMEOUT_S, type BuiltArgs, type EngineAdapter, type EngineStatus, type RunRequest, type Spawned } from "./types.js";

const MODELS_TTL_MS = 10 * 60_000;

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


const STATUS_TIMEOUT_MS = 30_000;

/** Maps `agy models` into an EngineStatus: at least one listed model means signed in; no detail is taken from the CLI output. */
export function parseAgyStatus(code: number | null, stdout: string, errCode?: string): EngineStatus {
  if (errCode === "ENOENT") return { state: "missing" };
  return code === 0 && parseModels(stdout).length > 0 ? { state: "ready" } : { state: "logged-out" };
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
  canManage: false,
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
    const built = self.buildArgs(req);
    const env = req.env || built.env ? { ...req.env, ...built.env } : undefined;
    const p = spawnBuilt(self.exe(), built, req.cwd, false, false, env);
    return {
      child: p.child,
      read: p.read,
      result: async () => p.read()
    };
  },
  async status(): Promise<EngineStatus> {
    const r = await runShort((this ?? agyEngine).exe(), ["models"], STATUS_TIMEOUT_MS);
    return parseAgyStatus(r.code, r.stdout, r.errCode);
  },
  loginCommand(): string[] { return []; },
  async models(force = false): Promise<ModelInfo[]> { return refreshModels("engines", force); }
};
