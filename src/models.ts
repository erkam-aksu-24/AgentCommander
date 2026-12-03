/**
 * Model helpers shared by the MCP server, the dispatcher and the dashboard.
 * Every engine registered in src/engines (agy, claude, codex, ...) can do work; each module owns its model ids and effort suffix
 * (claude "opus-high", codex "gpt-5.5@high", agy none). A task's model override is written "<engine>:<model>", e.g. "agy:<id>",
 * "claude:<alias>" or "codex:<model>"; it splits at the first ':'.
 */
import { read, write } from "./db/tx.js";
import { agyPath, fetchModels, parseModels, refreshModels } from "./engines/agy.js";
import { CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude } from "./engines/claude.js";
import { getEngine, listEngines } from "./engines/index.js";
import { MODEL_ID_RE } from "./engines/types.js";
import type { Engine, ModelInfo, Settings } from "./store.js";

export { MODEL_ID_RE, fetchModels, parseModels, refreshModels };
export { agyPath, CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude };

/** Models known for every registered engine (via each adapter's `models()`). Errors yield `[]`. */
export async function knownModels(force = false): Promise<Record<string, ModelInfo[]>> {
  const entries = await Promise.all(listEngines().map(async e => {
    try { return [e.id, await e.models(force)] as const; }
    catch { return [e.id, [] as ModelInfo[]] as const; }
  }));
  return Object.fromEntries(entries);
}

/** Every model a task or team slot may use, with qualified ids ("<engine>:<model>"). */
export function allQualified(known: Record<string, ModelInfo[]>): ModelInfo[] {
  return listEngines().flatMap(e =>
    (Object.hasOwn(known, e.id) ? known[e.id]! : []).map(m => ({ id: `${e.id}:${m.id}`, name: `${m.name} (${e.label})` }))
  );
}

export function parseQualified(q: string | undefined): { engine: Engine; model: string } | null {
  const m = /^([a-z0-9-]+):(.+)$/.exec(q ?? "");
  return m && getEngine(m[1]!) ? { engine: m[1]!, model: m[2]! } : null;
}

/** True when `engine`+`model` is something we may launch. */
export function validModel(engine: Engine, model: string, known: Record<string, ModelInfo[]>): boolean {
  const adapter = getEngine(engine);
  if (!adapter) return false;
  return adapter.validModel(model, Object.hasOwn(known, engine) ? known[engine]! : []);
}

export interface Route { engine: Engine; model: string; level: number; why: string }

/** Which engine/model runs a task: explicit task.model > team[level] > team[3] > built-in default. */
export function resolveRoute(task: { model?: string; level?: number }, settings: Settings, known: Record<string, ModelInfo[]>): Route {
  const level = Math.min(6, Math.max(1, Math.round(task.level ?? 3)));
  const q = parseQualified(task.model);
  if (q && validModel(q.engine, q.model, known)) return { ...q, level, why: "görevde belirtilen model" };
  for (const lv of [String(level), "3"]) {
    const slot = settings.team[lv];
    if (slot && validModel(slot.engine, slot.model, known)) return { engine: slot.engine, model: slot.model, level, why: `seviye ${level}${lv === "3" && level !== 3 ? " (yedek: seviye 3)" : ""}` };
  }
  return { engine: "agy", model: "gemini-3.8-flash-high", level, why: "yerleşik varsayılan" };
}
