import type { ApiState, Run } from "../api/types";
import type { ViewId } from "./views";

export const isOnline = (s: ApiState, a: { lastSeen: string }): boolean => s.now - Date.parse(a.lastSeen) < 300_000;

export const runsActive = (s: ApiState): Run[] => s.runs.filter(r => r.status === "running" && s.running.includes(r.id));

/** Worker agents to list: registered agents (minus me and system ones) plus hand-driven profiles. */
export function agentNames(s: ApiState): string[] {
  const names = Object.keys(s.agents).filter(n => n !== s.me && s.agents[n].role !== "system" && n !== "dispatcher" && n !== "manager");
  for (const n of Object.keys(s.profiles)) if (!names.includes(n)) names.push(n);
  return names;
}

export function headerMetrics(s: ApiState): { todo: number; newLastHour: number; busy: number; review: number; locks: number } {
  return {
    todo: s.tasks.filter(t => t.status === "todo").length,
    newLastHour: s.tasks.filter(t => s.now - Date.parse(t.createdAt) < 3_600_000).length,
    busy: runsActive(s).filter(r => r.kind === "worker").length,
    review: s.tasks.filter(t => t.status === "review").length,
    locks: Object.keys(s.locks).length,
  };
}

/** Badge text per nav item; items without a badge are left out. */
export function navCounts(s: ApiState): Partial<Record<ViewId, string>> {
  const out: Partial<Record<ViewId, string>> = {};
  const live = runsActive(s).filter(r => r.kind === "worker").length;
  const projects = Object.keys(s.projects).length;
  const teams = Object.keys(s.teams).length;
  if (live) out.live = String(live);
  if (projects) out.projects = String(projects);
  if (teams) out.teams = String(teams);
  out.team = s.settings.manager.model;
  return out;
}

export const validProjectFilter = (s: ApiState, f: string): string => (f && Object.hasOwn(s.projects, f) ? f : "");

export const filteredTaskCount = (s: ApiState, f: string): number =>
  f ? s.tasks.filter(t => t.project === f).length : s.tasks.length;

/** Second line of the pause bar; the "finishing" part is left out when nothing runs. */
export const pauseHint = (todo: number, active: number): string =>
  todo + " görev bekliyor" + (active ? " · " + active + " iş bitiyor, yenisi başlamaz" : "") + " · Devam edince kaldığı yerden sürer.";

/** Display name for an actor: the user's own name stands in for their internal id. */
export const who = (s: ApiState, name: string): string => (name === s.me ? s.displayName : name);
