import type { ApiState, Skill, Task, Team } from "../api/types";
import { validProjectFilter } from "./derive";

export const teamTasks = (s: ApiState, name: string): Task[] => s.tasks.filter(t => t.team === name);

/** Teams in team.startAfter that still have unfinished tasks, order kept. */
export const waitingOn = (s: ApiState, team: Team): string[] =>
  team.startAfter.filter(n => s.tasks.some(x => x.team === n && x.status !== "done"));

export function teamState(s: ApiState, team: Team): { cls: "" | "warn" | "ok"; label: string } {
  if (!team.startAfter.length) return { cls: "", label: "Hemen başlar (paralel)" };
  const w = waitingOn(s, team);
  return w.length ? { cls: "warn", label: "Bekliyor: " + w.join(", ") } : { cls: "ok", label: "Sırası geldi" };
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
  skills: string[]; startAfter: string[]; talksTo: string[]; ownsApi: boolean;
};

/** POST /api/team body. Drops a project or startAfter team deleted since the editor opened;
 *  talksTo keeps unknown names (the server allows them). */
export const teamSaveBody = (s: ApiState, f: TeamForm): TeamForm => ({
  ...f,
  name: f.name.trim(),
  project: validProjectFilter(s, f.project),
  startAfter: f.startAfter.filter(n => Object.hasOwn(s.teams, n)),
});
