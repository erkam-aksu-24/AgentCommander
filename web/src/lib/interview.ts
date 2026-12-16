import { t as tr } from "../i18n";
import type { DraftTeam, Interview, InterviewAnswer, InterviewQuestion } from "../api/types";

export type AnswerDraft = Record<string, { selected: string[]; other: string }>;

export const BRIEF_MAX = 8000;
export const CONVENTIONS_MAX = 4000;
export const TEAM_NAME_RE = /^[\p{L}\p{N}_. -]{1,40}$/u;
export const MAX_TEAMS = 6;
export const MAX_TEAM_SKILLS = 12;
export const TEAM_DESC_MAX = 300;
export const TEAM_INSTR_MAX = 4000;

export function pickOption(d: AnswerDraft, q: InterviewQuestion, label: string): AnswerDraft {
  const prev = d[q.id] ?? { selected: [], other: "" };
  if (!q.multi) return { ...d, [q.id]: { selected: [label], other: "" } };
  const next = new Set(prev.selected);
  if (next.has(label)) next.delete(label);
  else next.add(label);
  const selected = q.options.map(o => o.label).filter(l => next.has(l));
  return { ...d, [q.id]: { selected, other: prev.other } };
}

export function setOther(d: AnswerDraft, q: InterviewQuestion, text: string): AnswerDraft {
  const prev = d[q.id] ?? { selected: [], other: "" };
  const selected = !q.multi && text.trim().length > 0 ? [] : prev.selected;
  return { ...d, [q.id]: { selected, other: text } };
}

export function isAnswered(q: InterviewQuestion, d: AnswerDraft): boolean {
  const entry = d[q.id];
  return !!entry && (entry.selected.length > 0 || entry.other.trim().length > 0);
}

export function allAnswered(qs: InterviewQuestion[], d: AnswerDraft): boolean {
  return qs.every(q => isAnswered(q, d));
}

export function answersBody(qs: InterviewQuestion[], d: AnswerDraft): InterviewAnswer[] {
  return qs.map(q => {
    const entry = d[q.id];
    const selected = entry ? [...entry.selected] : [];
    const other = entry?.other.trim() ?? "";
    return other ? { questionId: q.id, selected, other } : { questionId: q.id, selected };
  });
}

export function answerSummary(_q: InterviewQuestion, a?: InterviewAnswer): string {
  if (!a) return tr("interview.noAnswer");
  const parts: string[] = [];
  if (a.selected.length) parts.push(a.selected.join(", "));
  const other = a.other?.trim();
  if (other) parts.push(tr("interview.otherAnswer", { text: other }));
  return parts.length ? parts.join("; ") : tr("interview.noAnswer");
}

export function interviewStatusText(iv: Interview): string {
  if (iv.status === "thinking") return tr("interview.status.thinking");
  if (iv.status === "asking") return tr("interview.status.asking", { count: iv.turns.length });
  if (iv.status === "draft") return tr("interview.status.draft");
  return tr("interview.status.error");
}

export function emptyDraftTeam(existing: DraftTeam[]): DraftTeam {
  const used = new Set(existing.map(t => t.name));
  let n = 1;
  while (used.has(tr("interview.teamDefaultPrefix") + n)) n++;
  return { name: tr("interview.teamDefaultPrefix") + n, description: "", instructions: "", startAfter: [], talksTo: [], ownsApi: false, skills: [] };
}

export function removeDraftTeam(teams: DraftTeam[], index: number): DraftTeam[] {
  if (index < 0 || index >= teams.length) return teams;
  const removedName = teams[index]!.name;
  const rest = teams.filter((_, i) => i !== index);
  if (rest.some(t => t.name === removedName)) return rest;
  return rest.map(t => ({
    ...t,
    startAfter: t.startAfter.filter(x => x !== removedName),
    talksTo: t.talksTo.filter(x => x !== removedName),
  }));
}

export function renameDraftTeam(teams: DraftTeam[], from: string, to: string): DraftTeam[] {
  if (from === to) return teams;
  const targetIdx = teams.findIndex(t => t.name === from);
  if (targetIdx < 0) return teams;
  const fromUnique = teams.filter(t => t.name === from).length === 1;
  const toExists = teams.some((t, i) => i !== targetIdx && t.name === to);
  if (!fromUnique || toExists) {
    return teams.map((t, i) => (i === targetIdx ? { ...t, name: to } : t));
  }
  const swap = (list: string[]): string[] => {
    const out: string[] = [];
    for (const x of list) {
      const next = x === from ? to : x;
      if (!out.includes(next)) out.push(next);
    }
    return out;
  };
  return teams.map((t, i) => ({
    ...t,
    name: i === targetIdx ? to : t.name,
    startAfter: swap(t.startAfter),
    talksTo: swap(t.talksTo),
  }));
}

export function addTeamSkill(t: DraftTeam, name: string): DraftTeam {
  if (t.skills.length >= MAX_TEAM_SKILLS || t.skills.some(s => s.name === name)) return t;
  return { ...t, skills: [...t.skills, { name, why: "" }] };
}

export function draftTeamProblems(teams: DraftTeam[]): string[] {
  const probs: string[] = [];
  if (teams.length > MAX_TEAMS) probs.push(tr("interview.problems.maxTeams", { max: MAX_TEAMS }));
  const seen = new Set<string>();
  const dupes = new Set<string>();
  const byName = new Map<string, string[]>();
  for (const t of teams) {
    const trimmed = t.name.trim();
    if (!trimmed || !TEAM_NAME_RE.test(trimmed)) {
      probs.push(tr("interview.problems.invalidName", { name: t.name }));
      continue;
    }
    if (seen.has(trimmed)) {
      if (!dupes.has(trimmed)) {
        dupes.add(trimmed);
        probs.push(tr("interview.problems.duplicate", { name: trimmed }));
      }
    } else {
      seen.add(trimmed);
      byName.set(trimmed, t.startAfter);
    }
  }
  const visit = new Map<string, 1 | 2>();
  const hasCycle = (n: string): boolean => {
    const st = visit.get(n);
    if (st === 1) return true;
    if (st === 2) return false;
    visit.set(n, 1);
    for (const dep of byName.get(n) ?? []) {
      if (byName.has(dep) && hasCycle(dep)) return true;
    }
    visit.set(n, 2);
    return false;
  };
  for (const n of byName.keys()) {
    if (hasCycle(n)) {
      probs.push(tr("interview.problems.cycle"));
      break;
    }
  }
  return probs;
}
