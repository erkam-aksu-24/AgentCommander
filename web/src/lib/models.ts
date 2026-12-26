import type { ApiState, EngineView, Run, Settings } from "../api/types";
import type { ModelOption } from "../api/useModels";
import { MODEL_ID_RE, quotaKey } from "../../../src/engines/types";
import { visibleTasks } from "./derive";
import { t } from "../i18n";

const EFFORT_LABEL: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max" };

/** "opus-high" / "gpt-5.5@high" -> base + effort, using the engine's separator; an id without a known effort suffix is all base. */
export function splitModel(id: string, eng: EngineView): { base: string; effort: string } {
  const sep = eng.effortSep ?? "";
  if (!sep) return { base: id, effort: "" };
  const effort = [...eng.efforts]
    .sort((a, b) => b.length - a.length)
    .find(e => e.length > 0 && id.endsWith(sep + e) && id.length > sep.length + e.length);
  if (!effort) return { base: id, effort: "" };
  const base = id.slice(0, -(sep.length + effort.length));
  return sep === "@" && base.includes("@") ? { base: id, effort: "" } : { base, effort };
}

/** Inverse of splitModel; an engine without an effort separator ignores the effort. */
export function joinModel(base: string, effort: string, eng: EngineView): string {
  return eng.effortSep && effort ? base + eng.effortSep + effort : base;
}

/** The distinct base models of an engine; the current one stays selectable when it is not listed. */
export function engineModelOptions(eng: EngineView, current: string): ModelOption[] {
  const bases = [...new Set(eng.models.map(m => splitModel(m.id, eng).base))];
  const cur = splitModel(current, eng).base;
  if (cur && !bases.includes(cur)) bases.push(cur);
  return bases.map(id => ({ id, name: eng.models.find(m => m.id === id)?.name ?? id }));
}

/** Case-insensitive search across model id and name; a blank query returns all options. */
export function filterModelOptions(opts: ModelOption[], query: string): ModelOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return opts;
  return opts.filter(o => o.id.toLowerCase().includes(q) || o.name.toLowerCase().includes(q));
}

/** Provider prefix before the first "/" in a model id, or "" when ungrouped. */
export function modelGroup(id: string): string {
  const i = id.indexOf("/");
  return i > 0 ? id.slice(0, i) : "";
}

/** Model id without its provider group prefix. */
export function modelShortName(id: string): string {
  const i = id.indexOf("/");
  return i > 0 ? id.slice(i + 1) : id;
}

/** Row text of an option: a distinct name is the label with the short id beside it; otherwise the short id alone. */
export function modelOptionText(opt: ModelOption): { label: string; id: string } {
  const short = modelShortName(opt.id);
  if (opt.name === opt.id || opt.name === short) return { label: short, id: "" };
  return { label: opt.name, id: short };
}

/** Groups model options by provider in order of first appearance, preserving item order. */
export function groupModelOptions(opts: ModelOption[]): { group: string; items: ModelOption[] }[] {
  const groups: { group: string; items: ModelOption[] }[] = [];
  const byGroup = new Map<string, ModelOption[]>();
  for (const o of opts) {
    const group = modelGroup(o.id);
    let items = byGroup.get(group);
    if (!items) {
      items = [];
      byGroup.set(group, items);
      groups.push({ group, items });
    }
    items.push(o);
  }
  return groups;
}

/** True when a model id ends with ":free" or "-free" (case-insensitive). */
export function isFreeModel(id: string): boolean {
  return /[:-]free$/i.test(id);
}

/** Clamps keyboard navigation within [0, count - 1], or -1 when the list is empty. */
export function stepIndex(count: number, index: number, delta: number): number {
  if (count <= 0) return -1;
  return Math.max(0, Math.min(count - 1, index + delta));
}

/** Effort choices of an engine; "" = the model's default effort. Empty when the engine has no effort setting. */
export function effortOptions(eng: EngineView): { id: string; label: string }[] {
  if (!eng.effortSep || !eng.efforts.length) return [];
  return [{ id: "", label: t("models.effort.default") }, ...eng.efforts.map(e => ({ id: e, label: t("models.effort.named", { label: EFFORT_LABEL[e] ?? e }) }))];
}

/** `want` when its base model is listed (or the list is empty and the id is well formed), else the engine's first model. */
function usableDefault(eng: EngineView, want: string | undefined): string | undefined {
  if (want) {
    const base = splitModel(want, eng).base;
    if (eng.models.length ? eng.models.some(m => splitModel(m.id, eng).base === base) : MODEL_ID_RE.test(base)) return want;
  }
  return eng.models[0]?.id;
}

/** The model a level gets when it switches to `eng`: the engine's default for that level if usable, else its first model. */
export function levelDefaultModel(eng: EngineView, level: number): string | undefined {
  return usableDefault(eng, eng.defaults?.levels?.[level]);
}

/** The model the manager gets when it switches to `eng`: the engine's manager default if usable, else its first model. */
export function managerDefaultModel(eng: EngineView): string | undefined {
  return usableDefault(eng, eng.defaults?.manager);
}

export function managerEngines(list: EngineView[]): EngineView[] {
  return list.filter(e => e.canManage);
}

/** Options of an engine select for an agent that needs a managing engine; the stored engine stays listed even when it is not (yet). */
export function managerChoices(list: EngineView[], current?: string): { id: string; label: string; disabled: boolean }[] {
  const choices = managerEngines(list).map(e => ({
    id: e.id,
    label: e.state === "ready" ? e.label : t("models.manager.engineLabel", { label: e.label, state: stateBadge(e.state).text }),
    disabled: !e.models.length,
  }));
  if (current && !choices.some(c => c.id === current)) {
    choices.push({ id: current, label: list.find(e => e.id === current)?.label ?? current, disabled: false });
  }
  return choices;
}

/** Display label of an engine from `/api/engines`, falling back to its id (legacy runs without `engine` are "agy"). */
export function engineLabel(list: EngineView[], id: string | undefined): string {
  const key = id || "agy";
  return list.find(e => e.id === key)?.label ?? key;
}

const BADGES = {
  missing: { text: t("models.badge.missing"), cls: "bad" },
  "logged-out": { text: t("models.badge.loggedOut"), cls: "warn" },
  ready: { text: t("models.badge.ready"), cls: "ok" },
} as const;

/** Badge text and its `.bd` modifier class for an engine state. */
export function stateBadge(state: EngineView["state"]): (typeof BADGES)[EngineView["state"]] {
  return BADGES[state];
}

export const LEVEL_DESCRIPTIONS: Record<number, string> = {
  1: t("models.levelDesc.l1"),
  2: t("models.levelDesc.l2"),
  3: t("models.levelDesc.l3"),
  4: t("models.levelDesc.l4"),
  5: t("models.levelDesc.l5"),
  6: t("models.levelDesc.l6"),
};

export function levelUsage(s: ApiState, level: number): { open: number; total: number; skills: number } {
  const ts = visibleTasks(s).filter(t => (t.level || 3) === level);
  return {
    open: ts.filter(t => t.status !== "done").length,
    total: ts.length,
    skills: Object.values(s.skills).filter(k => (k.levels || []).includes(level)).length,
  };
}

/** What a worker of this level reads each task: level skills plus global ones; the prompt limit is about 14 KB. */
export function levelSkillInfo(s: ApiState, level: number): { applied: number; globals: number; kb: number; over: boolean } {
  const all = Object.values(s.skills);
  const applied = all.filter(k => (k.levels || []).includes(level));
  const globals = all.filter(k => k.global);
  const kb = Math.round([...applied, ...globals].reduce((n, k) => n + (k.size || 0), 0) / 1024);
  return { applied: applied.length, globals: globals.length, kb, over: kb > 14 };
}

export function nextLevels(levels: number[] | undefined, level: number, on: boolean): number[] {
  const cur = (levels || []).filter(x => x !== level);
  return (on ? [...cur, level] : cur).sort((a, b) => a - b);
}

export function runLabel(s: ApiState, run: Run): string {
  if (run.kind === "plan") return t("models.run.plan", { project: run.project ?? "" });
  if (run.kind === "interview") return t("models.run.interview", { project: run.project ?? "" });
  if (run.kind === "chat") return t("models.run.chat");
  if (run.kind === "review") return t("models.run.review");
  if (run.kind === "memory") return run.project ? t("models.run.memory", { project: run.project }) : t("models.run.memoryGeneral");
  const task = s.tasks.find(x => x.id === run.taskId);
  return task ? t("models.run.task", { id: task.id, title: task.title }) : t("models.run.taskFallback");
}

export function runKindTag(kind: Run["kind"]): string {
  return kind === "plan" ? t("models.kindTag.plan") : kind === "review" ? t("models.kindTag.review") : kind === "chat" ? t("models.kindTag.chat") : kind === "triage" ? t("models.kindTag.triage") : kind === "interview" ? t("models.kindTag.interview") : kind === "memory" ? t("models.kindTag.memory") : t("models.kindTag.worker");
}

export function splitList(text: string, by: "lines" | "commas"): string[] {
  return text.split(by === "lines" ? "\n" : /[, ]+/).map(x => x.trim()).filter(Boolean);
}

/**
 * A permission mode an engine does not list runs on that engine as "edits" (its adapter falls back to edit-only).
 * Returns the note for the chosen mode, or "" when every engine supports it.
 */
export function permFallbackNote(engines: EngineView[], perm: Settings["permission"]): string {
  const labels = engines.filter(e => !e.permissions.includes(perm)).map(e => e.label);
  if (!labels.length) return "";
  return t(perm === "sandbox" ? "models.permNoteSandbox" : "models.permNote", { labels: labels.join(t("models.permNoteJoiner")) });
}

/** Quota key of a stored slot as the panel sees it (an unknown engine counts as its own key). */
export function slotQuotaKey(engines: EngineView[], slot: { engine: string; model: string }): string {
  return quotaKey(engines.find(e => e.id === slot.engine) ?? { id: slot.engine }, slot.model);
}

type Slot = { engine: string; model: string };
const onOtherQuota = (engines: EngineView[], eng: EngineView, primary: Slot) => (id: string | undefined): id is string =>
  id !== undefined && slotQuotaKey(engines, { engine: eng.id, model: id }) !== slotQuotaKey(engines, primary);

/** The model a level's fallback gets when switched to `eng`: the level default if it is on another quota than the primary, else the first such model; undefined = `eng` cannot be this level's fallback. */
export function fallbackDefaultModel(eng: EngineView, primary: Slot, engines: EngineView[], level: number): string | undefined {
  const other = onOtherQuota(engines, eng, primary);
  const want = levelDefaultModel(eng, level);
  return other(want) ? want : eng.models.map(m => m.id).find(other);
}

/** Why the fallback button of `eng` is disabled (or its state note), or undefined when it is a plain choice. */
export function fallbackButtonTitle(eng: EngineView, primary: Slot, engines: EngineView[], level: number): string | undefined {
  if (!eng.models.length) return t("models.modelListFailed", { label: eng.label });
  if (fallbackDefaultModel(eng, primary, engines, level) === undefined) {
    return eng.quotaScope === "provider" ? t("models.fallback.needProviderModel") : t("models.fallback.needProviderEngine");
  }
  return eng.state !== "ready" ? t("models.stateTitle", { label: eng.label, state: stateBadge(eng.state).text }) : undefined;
}
