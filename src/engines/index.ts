/** Engine adapter registry: lists built-in engines and looks them up by id. */
import { agyEngine } from "./agy.js";
import { claudeEngine } from "./claude.js";
import { codexEngine } from "./codex.js";
import { opencodeEngine } from "./opencode.js";
import type { EngineAdapter } from "./types.js";

export type * from "./types.js";
export { RUN_TIMEOUT_S, quotaKey } from "./types.js";
export { agyEngine, agyPath } from "./agy.js";
export { claudeEngine, claudePath } from "./claude.js";
export { codexEngine, codexPath } from "./codex.js";
export { opencodeEngine, opencodePath } from "./opencode.js";

const BUILTIN: EngineAdapter[] = [claudeEngine, agyEngine, codexEngine, opencodeEngine];
let override: EngineAdapter[] | null = null;

/** Returns every registered engine adapter. */
export function listEngines(): EngineAdapter[] {
  return [...(override ?? BUILTIN)];
}

/** Looks up an engine adapter by id, or undefined if unknown. */
export function getEngine(id: string): EngineAdapter | undefined {
  return (override ?? BUILTIN).find(e => e.id === id);
}

/** Replaces the active engine list in tests; pass null to restore the built-in engines. */
export function setEnginesForTest(list: EngineAdapter[] | null): void {
  override = list ? [...list] : null;
}
