/**
 * Agent profiles: a named way of working (engine, model, permission, skills, instructions) that a level or a team can point to instead
 * of a bare model. A level without a profile keeps its plain engine + model, so older settings work unchanged. Pure: the panel uses it too.
 *
 * What applies to a task: the team's profile, else the profile of the task's level. A model set on the task itself, or a fallback after a
 * quota error, replaces only the engine and model; the rest of the profile still applies.
 */
import type { AgentProfile, Settings, Team, TeamSlot } from "./store.js";

export const PROFILES_MAX = 30;
export const PROFILE_SKILLS_MAX = 40;

type WithProfiles = Pick<Settings, "profiles">;

export function agentProfile(s: WithProfiles, name: string | undefined): AgentProfile | undefined {
  return name !== undefined && s.profiles && Object.hasOwn(s.profiles, name) ? s.profiles[name] : undefined;
}

/** Engine and model of a level as they really apply; `profile` only when it exists. */
export function levelSlot(s: WithProfiles & Pick<Settings, "team">, level: number): TeamSlot | undefined {
  const slot = s.team[String(level)];
  if (!slot) return undefined;
  const p = agentProfile(s, slot.profile);
  return p ? { engine: p.engine, model: p.model, profile: p.name } : { engine: slot.engine, model: slot.model };
}

export function taskProfile(
  s: WithProfiles & Pick<Settings, "team">, teams: Record<string, Pick<Team, "profile">>, task: { team?: string; level?: number }
): AgentProfile | undefined {
  const team = task.team !== undefined && Object.hasOwn(teams, task.team) ? teams[task.team] : undefined;
  return agentProfile(s, team?.profile) ?? agentProfile(s, s.team[String(task.level ?? 3)]?.profile);
}

/** Removes a profile and the levels' references to it; their plain model takes over again. */
export function dropProfile(s: WithProfiles & Pick<Settings, "team">, name: string): boolean {
  if (!agentProfile(s, name)) return false;
  delete s.profiles![name];
  if (!Object.keys(s.profiles!).length) delete s.profiles;
  for (const slot of Object.values(s.team)) if (slot.profile === name) delete slot.profile;
  return true;
}
