/**
 * Model helpers shared by the MCP server, the dispatcher and the dashboard.
 * Every engine registered in src/engines (agy, claude, codex, ...) can do work; each module owns its model ids and effort suffix
 * (claude "opus-high", codex "gpt-5.5@high", agy none). A task's model override is written "<engine>:<model>", e.g. "agy:<id>",
 * "claude:<alias>" or "codex:<model>"; it splits at the first ':'.
 */
import { agyPath, fetchModels, parseModels, refreshModels } from "./engines/agy.js";
import { CLAUDE_ALIASES, CLAUDE_EFFORTS, CLAUDE_MODELS, claudeLabel, claudePath, splitClaude } from "./engines/claude.js";
import { getEngine, listEngines } from "./engines/index.js";
import { MODEL_ID_RE } from "./engines/types.js";
import { LEVELS, LEVEL_LABELS, type Engine, type ModelInfo, type Settings, type Team } from "./store.js";
import { levelSlot, taskProfile } from "./profiles.js";
import { t } from "./i18n/index.js";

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

export interface Route {
  engine: Engine; model: string; level: number; why: string;
  /** Set when this is the level's fallback slot, run because `fallbackFrom` hit its quota or lost its login (see failover.ts). */
  fallbackFrom?: Engine;
  /** Agent profile whose instructions, skills and permission apply (see profiles.ts). */
  profile?: string;
}

/** Which engine/model runs a task: explicit task.model > profile of its team or level > team[level] > team[3] > built-in default. */
export function resolveRoute(task: { model?: string; level?: number; team?: string }, settings: Settings, known: Record<string, ModelInfo[]>, teams: Record<string, Pick<Team, "profile">> = {}): Route {
  const level = Math.min(6, Math.max(1, Math.round(task.level ?? 3)));
  const profile = taskProfile(settings, teams, { team: task.team, level });
  const by = profile ? { profile: profile.name } : {};
  const q = parseQualified(task.model);
  if (q && validModel(q.engine, q.model, known)) return { ...q, level, ...by, why: t("dispatch.route.taskModel") };
  if (profile && validModel(profile.engine, profile.model, known)) return { engine: profile.engine, model: profile.model, level, ...by, why: t("dispatch.route.profile", { level, name: profile.name }) };
  for (const lv of [String(level), "3"]) {
    const slot = settings.team[lv];
    if (slot && validModel(slot.engine, slot.model, known)) return { engine: slot.engine, model: slot.model, level, ...by, why: lv === "3" && level !== 3 ? t("dispatch.route.levelViaDefault", { level }) : t("dispatch.route.level", { level }) };
  }
  return { engine: "agy", model: "gemini-4-hydrogen-high", level, ...by, why: t("dispatch.route.builtIn") };
}

const MODEL_SUMMARY_LIMIT = 50;

const formatModelLine = (engineId: string, m: ModelInfo, label?: string) =>
  `- ${engineId}:${m.id}${m.name !== m.id ? ` - ${m.name}` : ""}${label ? ` (${label})` : ""}`;

function usedModelsFor(engineId: string, list: ModelInfo[], settings: Settings): ModelInfo[] {
  const slots = [
    ...LEVELS.map(l => levelSlot(settings, l)).filter(t => t?.engine === engineId).map(t => t!.model),
    ...(settings.manager.engine === engineId ? [settings.manager.model] : [])
  ];
  if (!slots.length) return [];
  const adapter = getEngine(engineId);
  const byId = new Set(list.map(m => m.id));
  const wanted = new Set<string>();
  for (const model of slots) {
    if (byId.has(model)) wanted.add(model);
    else {
      const base = adapter?.split(model).model;
      if (base && byId.has(base)) wanted.add(base);
    }
  }
  return list.filter(m => wanted.has(m.id));
}

/** Formats `collab_list_models` output; summarizes engines with 50+ models unless `engine` is specified. */
export function modelsReport(known: Record<string, ModelInfo[]>, settings: Settings, engine?: string): string {
  if (engine !== undefined) {
    const list = Object.hasOwn(known, engine) ? known[engine]! : [];
    const label = getEngine(engine)?.label ?? engine;
    return [
      `# ${label} models (${list.length})`,
      ...list.map(m => formatModelLine(engine, m)),
      ...(list.length ? [] : engine === "agy"
        ? ["", "(agy models could not be listed: is the Antigravity CLI installed and signed in?)"]
        : ["", `(${engine} models could not be listed)`]),
      "", "Set level (1-6) in collab_create_task; set model only to override."
    ].join("\n");
  }
  const ids = [
    ...listEngines().map(e => e.id).filter(id => Object.hasOwn(known, id)),
    ...Object.keys(known).filter(id => !getEngine(id))
  ];
  const total = ids.reduce((n, id) => n + known[id]!.length, 0);
  const modelLines: string[] = [];
  for (const id of ids) {
    const list = known[id]!;
    const label = getEngine(id)?.label ?? id;
    if (list.length < MODEL_SUMMARY_LIMIT) {
      for (const m of list) modelLines.push(formatModelLine(id, m, label));
    } else {
      for (const m of usedModelsFor(id, list, settings)) modelLines.push(formatModelLine(id, m, label));
      modelLines.push(`- ${label}: ${list.length} models; call collab_list_models with engine: "${id}" for the full list`);
    }
  }
  return [
    "# Team (difficulty level -> engine / model)",
    ...LEVELS.map(l => {
      const t = levelSlot(settings, l), fb = settings.fallback?.[String(l)];
      return `- Level ${l} (${LEVEL_LABELS[l]}): ${t ? `${t.engine} / ${t.model}${t.profile ? ` (profile "${t.profile}")` : ""}` : "unset"}${fb && fb.engine !== t?.engine ? ` (on quota/login errors: ${fb.engine} / ${fb.model})` : ""}`;
    }),
    `Manager (you): ${settings.manager.engine} / ${settings.manager.model}. Parallel workers: ${settings.parallel}.`, "",
    `# Models you may name in collab_create_task model= (${total})`,
    ...modelLines,
    ...((known.agy?.length ?? 0) ? [] : ["", "(agy models could not be listed: is the Antigravity CLI installed and signed in?)"]),
    "", "Set level (1-6) in collab_create_task; set model only to override."
  ].join("\n");
}
