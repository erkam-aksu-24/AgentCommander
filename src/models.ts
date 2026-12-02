/**
 * Model helpers shared by the MCP server, the dispatcher and the dashboard.
 * Two engines can do work: the Antigravity CLI (`agy`, any id from `agy models`) and Claude Code headless (`claude -p`, aliases haiku | sonnet | opus, optionally with an effort suffix like "opus-high").
 * A task's model override is written "agy:<id>" or "claude:<alias>".
 */
import { execFile } from "node:child_process";
import { read, write } from "./db/tx.js";
import { agyPath } from "./engines/agy.js";
import { CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude } from "./engines/claude.js";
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

/** Every model a task or team slot may use, with qualified ids ("agy:…", "claude:…"). */
export function allQualified(agyModels: ModelInfo[]): ModelInfo[] {
  return [
    ...agyModels.map(m => ({ id: `agy:${m.id}`, name: `${m.name} (agy)` })),
    ...CLAUDE_MODELS.map(m => ({ id: `claude:${m.id}`, name: m.name }))
  ];
}

export function parseQualified(q: string | undefined): { engine: Engine; model: string } | null {
  const m = /^(agy|claude):(.+)$/.exec(q ?? "");
  return m ? { engine: m[1] as Engine, model: m[2]! } : null;
}

/** True when `engine`+`model` is something we may launch. For agy the id must be in the known list (when the list is known). */
export function validModel(engine: Engine, model: string, agyKnown: ModelInfo[]): boolean {
  if (!MODEL_ID_RE.test(model)) return false;
  if (engine === "claude") return CLAUDE_ALIASES.includes(model);
  return agyKnown.length === 0 || agyKnown.some(m => m.id === model);
}

export interface Route { engine: Engine; model: string; level: number; why: string }

/** Which engine/model runs a task: explicit task.model > team[level] > team[3] > built-in default. */
export function resolveRoute(task: { model?: string; level?: number }, settings: Settings, agyKnown: ModelInfo[]): Route {
  const level = Math.min(6, Math.max(1, Math.round(task.level ?? 3)));
  const q = parseQualified(task.model);
  if (q && validModel(q.engine, q.model, agyKnown)) return { ...q, level, why: "görevde belirtilen model" };
  for (const lv of [String(level), "3"]) {
    const slot = settings.team[lv];
    if (slot && validModel(slot.engine, slot.model, agyKnown)) return { engine: slot.engine, model: slot.model, level, why: `seviye ${level}${lv === "3" && level !== 3 ? " (yedek: seviye 3)" : ""}` };
  }
  return { engine: "agy", model: "gemini-3.8-flash-high", level, why: "yerleşik varsayılan" };
}
