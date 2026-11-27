import type { Skill } from "../api/types";
import { matchSkills, skillKb } from "./teams";

/** Skills shown per page of the library list. */
export const SKILL_PAGE = 48;

export const isApplied = (k: Skill): boolean => !!(k.global || k.manager || k.levels?.length);

export function filterSkills(skills: Record<string, Skill>, query: string, appliedOnly: boolean): Skill[] {
  const matched = matchSkills(skills, query);
  return appliedOnly ? matched.filter(isApplied) : matched;
}

export const countText = (matched: number, total: number): string => matched + " / " + total + " beceri";

export const moreText = (remaining: number): string => "Daha fazla göster (" + remaining + " kaldı)";

export const skillKbOf = (k: Skill): number => skillKb(k.size);

export type TargetPatch = { global?: boolean; manager?: boolean; levels?: number[] };

export function targetBody(k: Skill, patch: TargetPatch): { name: string; global: boolean; manager: boolean; levels: number[] } {
  return {
    name: k.name,
    global: patch.global ?? !!k.global,
    manager: patch.manager ?? !!k.manager,
    levels: patch.levels ?? k.levels ?? [],
  };
}

/** True when the patch adds a target to a skill larger than 8 KB. */
export function needsSizeConfirm(k: Skill, patch: TargetPatch): boolean {
  const adds = patch.global === true || patch.manager === true || (patch.levels?.length ?? 0) > (k.levels?.length ?? 0);
  return adds && skillKbOf(k) > 8;
}

export const sizeConfirmText = (k: Skill): string =>
  k.name + " " + skillKbOf(k) + " KB; hedef ajanların her istemine eklenir ve yer kaplar (istem sınırı küçüktür). Yine de eklensin mi?";

export function toggleLevel(levels: number[] | undefined, n: number): number[] {
  const cur = levels ?? [];
  return (cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n]).sort((a, b) => a - b);
}

export const nameFromFile = (filename: string): string => filename.replace(/[.][^.]*$/, "").slice(0, 60);

export type SkillFormValue = { name: string; description: string; content: string; global: boolean };
export const EMPTY_SKILL_FORM: SkillFormValue = { name: "", description: "", content: "", global: false };
