/** Common engine adapter interface shared by claude, agy, and future CLI engines. */
import type { ChildProcess } from "node:child_process";
import type { Ctx7Files } from "../context7.js";
import type { ModelInfo, Permission } from "../store.js";

export const MODEL_ID_RE = /^[A-Za-z0-9._:/-]{1,80}$/;
export const RUN_TIMEOUT_S = 900;

export type EngineId = string;
export interface McpServer { command?: string; args?: string[]; env?: Record<string, string>; type?: "http"; url?: string; headers?: Record<string, string> }
export interface RunRequest {
  kind: "worker" | "manager" | "interview";
  model: string;                 // stored id incl. effort, e.g. "opus-high", "gpt-5.5@high"
  prompt: string; cwd: string; permission: Permission; addDirs: string[];
  mcp?: { configFile?: string; servers: Record<string, McpServer>; allowTools: string[] }; // configFile: claude's --mcp-config path
  managerCommands?: string[];    // manager only
  readDirs?: string[];           // manager only: folders outside cwd the run may read but not edit (e.g. the skills library)
  schema?: string;               // interview only (JSON text)
  agySettings?: string;          // agy only: --settings file
  ctx7?: Ctx7Files;              // worker context7 files (claude config / agy settings)
  env?: Record<string, string>;  // per-run environment supplied by the dispatcher
}
export interface BuiltArgs { args: string[]; stdin?: string; outFile?: string; schemaFile?: string; env?: Record<string, string> }
export interface EngineInfo {
  id: EngineId; label: string; installHint: string;
  efforts: readonly string[]; effortSep: "-" | "@" | "#" | null;
  canManage: boolean; mcp: boolean; permissions: readonly Permission[];
  managerCommands: "enforced" | "sandboxed";
  figma: boolean;
  managerNote?: string;
  /** Stored model ids the panel picks when a level (1-6) or the manager switches to this engine. */
  defaults?: { levels?: Record<number, string>; manager?: string };
}
export interface Spawned { child: ChildProcess; read: () => string; result: () => Promise<string | null> }
export interface EngineStatus { state: "missing" | "logged-out" | "ready"; detail?: string }
export type ManagerSetupState = { state: "ok" | "missing" | "stale"; legacy: string[] };
export interface EngineAdapter extends EngineInfo {
  exe(): string;
  split(id: string): { model: string; effort?: string };
  join(model: string, effort?: string): string;
  validModel(id: string, known: ModelInfo[]): boolean;
  buildArgs(req: RunRequest): BuiltArgs;          // pure
  run(req: RunRequest): Spawned;
  status(): Promise<EngineStatus>;
  loginCommand(): string[];                       // args after exe; [] = open the tool itself
  models(force?: boolean): Promise<ModelInfo[]>;
  managerSetup?: { status(indexJs: string): Promise<ManagerSetupState>; install(indexJs: string): Promise<void> };
}
