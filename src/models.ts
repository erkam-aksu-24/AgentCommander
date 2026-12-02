/**
 * Model helpers shared by the MCP server, the dispatcher and the dashboard.
 * Two engines can do work: the Antigravity CLI (`agy`, any id from `agy models`) and Claude Code headless (`claude -p`, aliases haiku | sonnet | opus, optionally with an effort suffix like "opus-high").
 * A task's model override is written "agy:<id>" or "claude:<alias>".
 */
import { execFile } from "node:child_process";
import { read, write } from "./db/tx.js";
import { agyPath } from "./engines/agy.js";
import { CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude } from "./engines/claude.js";
import { getEngine, listEngines } from "./engines/index.js";
import type { Engine, ModelInfo, Settings } from "./store.js";

export { agyPath, CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude };

const MODELS_TTL_MS = 10 * 60_000;
export const MODEL_ID_RE = /^[A-Za-z0-9._:/-]{1,80}$/;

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
  if (!MODEL_ID_RE.test(model)) return false;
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
