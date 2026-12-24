import type { AgentProfile, ApiState } from "../api/types";

export interface ProfileForm {
  name: string; description: string; engine: string; model: string;
  /** "" = the general permission mode. */
  permission: AgentProfile["permission"] | "";
  instructions: string; skills: string[];
}

/** Code-unit order, like the teams. */
export const profileList = (s: Pick<ApiState, "settings">): AgentProfile[] =>
  Object.values(s.settings.profiles ?? {}).sort((a, b) => (a.name < b.name ? -1 : 1));

/** A new profile starts from the model of the middle level. */
export function profileForm(s: Pick<ApiState, "settings">, p: AgentProfile | null): ProfileForm {
  const slot = s.settings.team["3"];
  return p
    ? { name: p.name, description: p.description ?? "", engine: p.engine, model: p.model, permission: p.permission ?? "", instructions: p.instructions ?? "", skills: [...p.skills] }
    : { name: "", description: "", engine: slot?.engine ?? "", model: slot?.model ?? "", permission: "", instructions: "", skills: [] };
}

/** Which levels and teams run as this profile. */
export function profileUse(s: Pick<ApiState, "settings" | "teams">, name: string): { levels: number[]; teams: string[] } {
  return {
    levels: Object.entries(s.settings.team).filter(([, slot]) => slot.profile === name).map(([l]) => Number(l)).sort((a, b) => a - b),
    teams: Object.values(s.teams).filter(x => x.profile === name).map(x => x.name).sort()
  };
}

/** Profiles that do not follow the general permission mode. */
export const ownPermission = (s: Pick<ApiState, "settings">): AgentProfile[] =>
  profileList(s).filter(p => p.permission !== undefined && p.permission !== s.settings.permission);
