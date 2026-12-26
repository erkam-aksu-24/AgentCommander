import { isArchived, onHold } from "../../../src/projects";
import type { ApiState, Run, Task } from "../api/types";
import type { ViewId } from "./views";
import { t } from "../i18n";

export const runsActive = (s: ApiState): Run[] => s.runs.filter(r => r.status === "running" && s.running.includes(r.id));

/** Running runs by who does them: the manager's job, the memory agent beside it, and the workers. */
export const agentRuns = (active: Run[]): { manager: Run | undefined; memory: Run | undefined; workers: Run[] } => ({
  manager: active.find(r => r.kind !== "worker" && r.kind !== "memory"),
  memory: active.find(r => r.kind === "memory"),
  workers: active.filter(r => r.kind === "worker"),
});

/** Tasks the panel shows: those of archived projects are left out. */
export const visibleTasks = (s: ApiState): Task[] => s.tasks.filter(t => !isArchived(s.projects, t.project));

/** Used-up budgets to warn about: nothing starts in an archived project anyway. */
export const usedUpBudgets = (s: ApiState) => (s.budgets ?? []).filter(b => b.over && !isArchived(s.projects, b.project));

/** Names for the project list: active in stored order, archived newest first. */
export const projectNames = (s: ApiState): { active: string[]; archived: string[] } => {
  const names = Object.keys(s.projects);
  return {
    active: names.filter(n => !isArchived(s.projects, n)),
    archived: names.filter(n => isArchived(s.projects, n)).sort((a, b) => s.projects[b]!.archivedAt!.localeCompare(s.projects[a]!.archivedAt!)),
  };
};

export function headerMetrics(s: ApiState): { todo: number; newLastHour: number; busy: number; review: number; locks: number } {
  const tasks = visibleTasks(s);
  return {
    todo: tasks.filter(t => t.status === "todo").length,
    newLastHour: tasks.filter(t => s.now - Date.parse(t.createdAt) < 3_600_000).length,
    busy: runsActive(s).filter(r => r.kind === "worker").length,
    review: tasks.filter(t => t.status === "review").length,
    locks: Object.keys(s.locks).length,
  };
}

/** Badge text per top-dock tab; tabs without a badge are left out. `usageWarnings` = engines not "ok" today. */
export function navCounts(s: ApiState, usageWarnings = 0): Partial<Record<ViewId, string>> {
  const out: Partial<Record<ViewId, string>> = {};
  const open = visibleTasks(s).filter(t => t.status !== "done").length;
  const live = runsActive(s).filter(r => r.kind === "worker").length;
  if (open) out.board = String(open);
  if (live) out.live = String(live);
  if (usageWarnings) out.usage = String(usageWarnings);
  return out;
}

/** Count chip next to the page title ("6 görev"); null where the design shows none. */
export function pageCount(s: ApiState, view: ViewId, projFilter: string): string | null {
  switch (view) {
    case "board": return t("shell.pageCount.board", { count: filteredTaskCount(s, validProjectFilter(s, projFilter)) });
    case "live": return t("shell.pageCount.live", { count: runsActive(s).filter(r => r.kind === "worker").length });
    case "teams": return t("shell.pageCount.teams", { count: Object.keys(s.teams).length });
    case "skills": return t("shell.pageCount.skills", { count: Object.keys(s.skills).length });
    default: return null;
  }
}

export const PERMISSION_LABEL: Record<ApiState["settings"]["permission"], string> = {
  edits: t("shell.permission.edits"), sandbox: t("shell.permission.sandbox"), full: t("shell.permission.full"),
};

/** "" for a name that is not on the active list (deleted or archived). */
export const validProjectFilter = (s: ApiState, f: string): string => (f && !onHold(s.projects, f) ? f : "");

/** A named project counts its own tasks, archived or not. */
export const filteredTaskCount = (s: ApiState, f: string): number =>
  f ? s.tasks.filter(t => t.project === f).length : visibleTasks(s).length;

/** Second line of the pause bar; the "finishing" part is left out when nothing runs. */
export const pauseHint = (todo: number, active: number): string =>
  t("shell.pauseBar.hint", { todo }) + (active ? t("shell.pauseBar.hintActive", { active }) : "") + t("shell.pauseBar.hintResume");

/** Display name for an actor: the user's own name stands in for their internal id. */
export const who = (s: ApiState, name: string): string => (name === s.me ? s.displayName : name);
