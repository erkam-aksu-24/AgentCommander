/** Turns a run description into an engine RunRequest and spawns it (no shell: arguments go straight to the executables). */
import type { Engine, Permission } from "../store.js";
import { getEngine, type McpServer, type RunRequest, type Spawned } from "../engines/index.js";
import type { Ctx7Files } from "../context7.js";
import { FIGMA_TOOLS } from "./mcpconfig.js";
import { t } from "../i18n/index.js";

export type ManagerOpts = { mcpConfig: string; servers?: Record<string, McpServer>; addDirs: string[]; readDirs?: string[]; commands: string[]; context7?: boolean; figma?: boolean };

export interface RunOptions {
  model: string;
  prompt: string;
  cwd: string;
  permission: Permission;
  /** A manager run (collab MCP server attached). */
  manager?: ManagerOpts;
  /** Extra folders of a worker run. */
  addDirs?: string[];
  /** Command prefixes a worker may run (Settings.workerCommands). */
  workerCommands?: string[];
  ctx7?: Ctx7Files;
  agySettings?: string;
  /** A discovery-interview run (JSON schema, no tools). Takes precedence over `manager`. */
  interview?: { schema: string };
  env?: Record<string, string>;
}

export function buildRunRequest(o: RunOptions): RunRequest {
  const { model, prompt, cwd, permission, manager, addDirs = [], workerCommands, ctx7, agySettings, interview, env } = o;
  if (interview) {
    return {
      kind: "interview", model, prompt, cwd, permission, addDirs: [], schema: interview.schema,
      ...(agySettings ? { agySettings } : {}),
      ...(env ? { env } : {})
    };
  }
  if (manager) {
    return {
      kind: "manager", model, prompt, cwd, permission, addDirs: manager.addDirs,
      mcp: {
        configFile: manager.mcpConfig, servers: manager.servers ?? {},
        allowTools: ["mcp__collab", ...(manager.context7 ? ["mcp__context7"] : []), ...(manager.figma ? [FIGMA_TOOLS] : [])]
      },
      managerCommands: manager.commands,
      ...(manager.readDirs?.length ? { readDirs: manager.readDirs } : {}),
      ...(agySettings ? { agySettings } : {}),
      ...(env ? { env } : {})
    };
  }
  return { kind: "worker", model, prompt, cwd, permission, addDirs, ctx7, agySettings, ...(workerCommands?.length ? { workerCommands } : {}), ...(env ? { env } : {}) };
}

/**
 * Builds CLI arguments (and stdin payload for interview runs) without spawning a process.
 * Test-only: scripts/engines-smoke.ts and scripts/smoke.ts check the claude/agy golden files through it (positional signature kept
 * for them); runs go through spawnEngine.
 */
export function engineArgs(
  r: { engine: Engine; model: string }, prompt: string, permission: Permission,
  manager?: ManagerOpts, addDirs: string[] = [], ctx7?: Ctx7Files, agySettings?: string,
  interview?: { schema: string }
): { args: string[]; stdin?: string } {
  const { args, stdin } = getEngine(r.engine)!.buildArgs(buildRunRequest({ model: r.model, prompt, cwd: "", permission, manager, addDirs, ctx7, agySettings, interview }));
  return stdin !== undefined ? { args, stdin } : { args };
}

export function spawnEngine(engine: Engine, o: RunOptions): Spawned {
  const adapter = getEngine(engine);
  if (!adapter) throw new Error(t("dispatch.unknownEngine", { engine }));
  return adapter.run(buildRunRequest(o));
}
