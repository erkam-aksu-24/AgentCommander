import type { ApiState, Run } from "../api/types";
import type { ViewId } from "./views";
import { t } from "../i18n";

export const runsActive = (s: ApiState): Run[] => s.runs.filter(r => r.status === "running" && s.running.includes(r.id));

/** Running runs by who does them: the manager's job, the memory agent beside it, and the workers. */
export const agentRuns = (active: Run[]): { manager: Run | undefined; memory: Run | undefined; workers: Run[] } => ({
  manager: active.find(r => r.kind !== "worker" && r.kind !== "memory"),
  memory: active.find(r => r.kind === "memory"),
  workers: active.filter(r => r.kind === "worker"),
});

export function headerMetrics(s: ApiState): { todo: number; newLastHour: number; busy: number; review: number; locks: number } {
  return {
    todo: s.tasks.filter(t => t.status === "todo").length,
    newLastHour: s.tasks.filter(t => s.now - Date.parse(t.createdAt) < 3_600_000).length,
    busy: runsActive(s).filter(r => r.kind === "worker").length,
    review: s.tasks.filter(t => t.status === "review").length,
    locks: Object.keys(s.locks).length,
  };
}

/** Badge text per top-dock tab; tabs without a badge are left out. `usageWarnings` = engines not "ok" today. */
export function navCounts(s: ApiState, usageWarnings = 0): Partial<Record<ViewId, string>> {
  const out: Partial<Record<ViewId, string>> = {};
  const open = s.tasks.filter(t => t.status !== "done").length;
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
    case "projects": return t("shell.pageCount.projects", { count: Object.keys(s.projects).length });
    case "teams": return t("shell.pageCount.teams", { count: Object.keys(s.teams).length });
    case "skills": return t("shell.pageCount.skills", { count: Object.keys(s.skills).length });
    default: return null;
  }
}

export const PERMISSION_LABEL: Record<ApiState["settings"]["permission"], string> = {
  edits: t("shell.permission.edits"), sandbox: t("shell.permission.sandbox"), full: t("shell.permission.full"),
};

export const validProjectFilter = (s: ApiState, f: string): string => (f && Object.hasOwn(s.projects, f) ? f : "");

export const filteredTaskCount = (s: ApiState, f: string): number =>
  f ? s.tasks.filter(t => t.project === f).length : s.tasks.length;

/** Second line of the pause bar; the "finishing" part is left out when nothing runs. */
export const pauseHint = (todo: number, active: number): string =>
  t("shell.pauseBar.hint", { todo }) + (active ? t("shell.pauseBar.hintActive", { active }) : "") + t("shell.pauseBar.hintResume");

/** Display name for an actor: the user's own name stands in for their internal id. */
export const who = (s: ApiState, name: string): string => (name === s.me ? s.displayName : name);
