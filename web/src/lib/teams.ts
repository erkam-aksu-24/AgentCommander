import { onHold } from "../../../src/projects";
import type { ApiState, Skill, Task, Team } from "../api/types";
import { t } from "../i18n";

export const teamTasks = (s: ApiState, name: string): Task[] => s.tasks.filter(t => t.team === name);

/** Teams in team.startAfter that still have unfinished tasks, order kept. Held tasks do not count, as on the server. */
export const waitingOn = (s: ApiState, team: Team): string[] =>
  team.startAfter.filter(n => s.tasks.some(x => x.team === n && x.status !== "done" && !onHold(s.projects, x.project)));

export function teamState(s: ApiState, team: Team): { cls: "" | "warn" | "ok"; label: string } {
  if (!team.startAfter.length) return { cls: "", label: t("teams.state.parallel") };
  const w = waitingOn(s, team);
  return w.length ? { cls: "warn", label: t("teams.state.waiting", { teams: w.join(", ") }) } : { cls: "ok", label: t("teams.state.turn") };
}

/** Other teams linked either way through talksTo, sorted. */
export const teamPeers = (s: ApiState, team: Team): string[] =>
  Object.values(s.teams)
    .filter(o => o.name !== team.name && (team.talksTo.includes(o.name) || o.talksTo.includes(team.name)))
    .map(o => o.name)
    .sort();

export function matchSkills(skills: Record<string, Skill>, query: string): Skill[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return Object.values(skills)
    .filter(k => {
      const hay = (k.name + " " + (k.description ?? "") + " " + (k.source ?? "")).toLowerCase();
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1)); // code-unit order, like the old UI
}

export const skillKb = (size: number | undefined): number => Math.max(1, Math.round((size ?? 0) / 1024));

export function selectedKb(skills: Record<string, Skill>, selected: Iterable<string>): number {
  let bytes = 0;
  for (const n of selected) bytes += skills[n]?.size ?? 0;
  return Math.round(bytes / 1024);
}

export type TeamForm = {
  name: string; description: string; project: string; instructions: string;
  /** Agent profile of its workers; "" = the level decides. */
  profile: string;
  skills: string[]; startAfter: string[]; talksTo: string[]; ownsApi: boolean;
};

/** POST /api/team body. Drops a project, profile or startAfter team deleted since the editor opened;
 *  talksTo keeps unknown names (the server allows them). */
export const teamSaveBody = (s: ApiState, f: TeamForm): TeamForm => ({
  ...f,
  name: f.name.trim(),
  project: Object.hasOwn(s.projects, f.project) ? f.project : "",
  profile: Object.hasOwn(s.settings.profiles ?? {}, f.profile) ? f.profile : "",
  startAfter: f.startAfter.filter(n => Object.hasOwn(s.teams, n)),
});

/** Position in the start order: 1 for teams that start at once, else one after the latest team they wait for. */
export function teamOrder(s: ApiState, team: Team, seen: Set<string> = new Set()): number {
  if (seen.has(team.name)) return 1; // a cycle cannot be saved, but never loop on bad data
  seen.add(team.name);
  const prev = team.startAfter.map(n => s.teams[n]).filter((t): t is Team => !!t);
  return prev.length ? 1 + Math.max(...prev.map(t => teamOrder(s, t, new Set(seen)))) : 1;
}

/** Short run state for the team card badge. */
export function teamRunState(s: ApiState, team: Team): { cls: "" | "info" | "ok" | "warn"; label: string } {
  const tasks = teamTasks(s, team.name);
  if (tasks.some(t => t.status === "in_progress")) return { cls: "info", label: t("teams.run.running") };
  if (waitingOn(s, team).length) return { cls: "", label: t("teams.run.waiting") };
  if (tasks.length && tasks.every(t => t.status === "done")) return { cls: "ok", label: t("teams.run.done") };
  return { cls: "", label: t("teams.run.ready") };
}

/** Every linked team pair once, as [a, b] with a < b. */
export function teamBridges(s: ApiState): [string, string][] {
  const out = new Map<string, [string, string]>();
  for (const t of Object.values(s.teams)) {
    for (const p of teamPeers(s, t)) {
      const pair = [t.name, p].sort() as [string, string];
      out.set(pair.join("\u0000"), pair);
    }
  }
  return [...out.values()].sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
}
