import type { Interview, InterviewAnswer, InterviewQuestion } from "../api/types";

export type AnswerDraft = Record<string, { selected: string[]; other: string }>;

export const BRIEF_MAX = 8000;
export const CONVENTIONS_MAX = 4000;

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
  if (!a) return "(cevapsız)";
  const parts: string[] = [];
  if (a.selected.length) parts.push(a.selected.join(", "));
  const other = a.other?.trim();
  if (other) parts.push("Diğer: " + other);
  return parts.length ? parts.join("; ") : "(cevapsız)";
}

export function interviewStatusText(iv: Interview): string {
  if (iv.status === "thinking") return "düşünüyor…";
  if (iv.status === "asking") return iv.turns.length + ". tur · soru bekliyor";
  if (iv.status === "draft") return "taslak hazır";
  return "hata";
}
