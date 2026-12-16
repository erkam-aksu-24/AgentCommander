/** Pure logic for chat cards: manager questions (collab_ask_user) and project proposals (collab_propose_project). */
import path from "node:path";
import type { ChatCard, ChatProjectCard, ChatQuestionsCard, InterviewAnswer, InterviewQuestion } from "./store.js";
import { MAX_BRIEF, MAX_CONVENTIONS, MAX_DOC, normalizeDraftTeams, parseQuestions } from "./interview.js";

/** 1-60 letters, digits, spaces, . _ -; not only dots and spaces ("." / ".." would point the project's inbox folder elsewhere). */
export const PROJECT_RE = /^(?![. ]+$)[\w. -]{1,60}$/;

type Result<T> = { ok: true; card: T } | { ok: false; reason: string };

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validates the questions of a collab_ask_user call (same limits as the project interview). */
export function questionsCard(raw: unknown): Result<ChatQuestionsCard> {
  const parsed = parseQuestions(raw);
  return parsed.ok ? { ok: true, card: { type: "questions", questions: parsed.questions } } : parsed;
}

/**
 * Validates a collab_propose_project call. The folder must be an absolute path; requirements and agents form an
 * optional draft that only counts when both are given. Unknown skills in teams are dropped (like the interview draft).
 */
export function projectCard(
  raw: Record<string, unknown>, skillNames: ReadonlySet<string>, isAbsolute: (p: string) => boolean = path.isAbsolute
): Result<ChatProjectCard> {
  const name = str(raw.name, 60);
  if (!PROJECT_RE.test(name)) return { ok: false, reason: "name: 1-60 letters, digits, spaces, . _ - (not only dots)" };
  const dir = str(raw.path, 400);
  if (!dir || !isAbsolute(dir)) return { ok: false, reason: "path must be an absolute folder path" };
  const brief = str(raw.brief, MAX_BRIEF);
  if (!brief) return { ok: false, reason: "brief must be a non-empty string" };
  const card: ChatProjectCard = { type: "project", name, path: dir, brief };
  const conventions = str(raw.conventions, MAX_CONVENTIONS);
  if (conventions) card.conventions = conventions;
  const requirements = str(raw.requirements, MAX_DOC);
  const agents = str(raw.agents, MAX_DOC);
  if (!requirements !== !agents) return { ok: false, reason: "requirements and agents must be given together" };
  if (requirements) {
    card.draft = { requirements, agents };
    if (Array.isArray(raw.teams) && raw.teams.length) {
      const teams = normalizeDraftTeams(raw.teams, skillNames);
      if (!teams.ok) return { ok: false, reason: teams.reason };
      card.draft.teams = teams.teams;
    }
  }
  return { ok: true, card };
}

/** One line per question with the user's choice and free text, sent to the manager as the user's own chat message. */
export function answersText(questions: InterviewQuestion[], answers: InterviewAnswer[]): string {
  const byId = new Map(answers.map(a => [a.questionId, a]));
  return questions.map(q => {
    const a = byId.get(q.id);
    const parts = [...(a?.selected ?? []), ...(a?.other ? [a.other] : [])];
    return `${q.header}: ${parts.length ? parts.join(", ") : "—"}`;
  }).join("\n");
}

/** Plain-text form of a card: stored as the message text so the manager's chat context and the archive can read it. */
export function cardText(card: ChatCard): string {
  if (card.type === "questions") {
    const lines = card.questions.map(q =>
      `- [${q.header}] ${q.text}${q.multi ? " (multi)" : ""} Options: ${q.options.map(o => o.label + (o.recommended ? " (recommended)" : "")).join("; ")}`
    );
    return ["[Questions for the user]", ...lines, ...(card.answers ? ["(answered)"] : [])].join("\n");
  }
  const draft = card.draft ? ` · draft with ${card.draft.teams?.length ?? 0} team(s)` : "";
  const status = card.status === "created" ? " (the user created it)" : card.status === "dismissed" ? " (the user dismissed it)" : " (waiting for the user)";
  return `[Project proposal] ${card.name} · ${card.path}${draft}${status}\n${card.brief}`;
}
