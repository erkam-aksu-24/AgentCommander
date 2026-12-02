/** Antigravity CLI adapter (`agy`). */
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MODEL_ID_RE, refreshModels } from "../models.js";
import type { ModelInfo } from "../store.js";
import { spawnBuilt } from "./spawn.js";
import type { BuiltArgs, EngineAdapter, EngineStatus, RunRequest, Spawned } from "./types.js";

export const RUN_TIMEOUT_S = 900;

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
    const p = spawnBuilt(self.exe(), self.buildArgs(req), req.cwd, false);
    return {
      child: p.child,
      read: p.read,
      result: async () => p.read()
    };
  },
  async status(): Promise<EngineStatus> { throw new Error("not implemented"); },
  loginCommand(): string[] { throw new Error("not implemented"); },
  async models(force = false): Promise<ModelInfo[]> { return refreshModels("engines", force); }
};
