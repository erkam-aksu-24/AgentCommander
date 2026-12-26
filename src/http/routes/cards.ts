/** Chat card actions: answering the manager's questions and creating (or dismissing) a project it proposed. */
import { promises as fs } from "node:fs";
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { HUMAN, act } from "../runtime.js";
import { addProject } from "../projectreg.js";
import { addMessage } from "../../chat.js";
import { answersText, cardText } from "../../chatcards.js";
import { validateAnswers } from "../../interview.js";
import { read } from "../../db/tx.js";
import type { Store } from "../../db/api.js";
import type { ChatProjectCard, Interview, Message } from "../../store.js";
import { t } from "../../i18n/index.js";

export const cardsRoutes = new Hono<Env>();

const AnswerBody = z.object({
  id: z.unknown().transform(v => (typeof v === "number" && Number.isInteger(v) ? v : 0)),
  answers: f.any()
});

const ProjectCardBody = z.object({
  id: z.unknown().transform(v => (typeof v === "number" && Number.isInteger(v) ? v : 0)),
  create: f.flag()
});


/** Message `id` and every message after it (oldest first). */
function fromMessage(st: Store, id: number): { m?: Message; later: Message[] } {
  const rows = st.messages.query({ minId: id });
  return rows[0]?.id === id ? { m: rows[0], later: rows.slice(1) } : { later: [] };
}

/** True when the user wrote in the same conversation after `m` (a later message closes an open question card, like in Claude Code). */
const userWroteAfter = (later: Message[], m: Message) =>
  later.some(x => x.from === HUMAN && (x.project ?? null) === (m.project ?? null));

cardsRoutes.post("/api/message/answer", async c => {
  const b = await readJson(c, AnswerBody);
  const r = await act(st => {
    const { m, later } = fromMessage(st, b.id);
    if (m?.card?.type !== "questions") return { error: t("http.cards.questionNotFound") };
    if (m.card.answers || userWroteAfter(later, m)) return { error: t("http.cards.questionsClosed") };
    const checked = validateAnswers(m.card.questions, b.answers, false);
    if (!checked.ok) return { error: checked.error };
    const card = { ...m.card, answers: checked.value };
    st.messages.update(m.id, { card, text: cardText(card) });
    addMessage(st, { from: HUMAN, to: "manager", text: answersText(card.questions, checked.value), ...(m.project ? { project: m.project } : {}) });
    return { error: null };
  });
  return r.error ? bad(c, r.error) : json(c, 200, { ok: true });
});

cardsRoutes.post("/api/message/project", async c => {
  const b = await readJson(c, ProjectCardBody);
  const found = await read(st => {
    const { m } = fromMessage(st, b.id);
    return m?.card?.type === "project" ? { card: m.card, taken: st.projects.get(m.card.name) } : null;
  });
  if (!found) return bad(c, t("http.cards.proposalNotFound"));
  if (found.card.status) return bad(c, t("http.cards.proposalSettled"));
  if (b.create) {
    if (found.taken) return bad(c, t(found.taken.archivedAt ? "http.projectArchived" : "http.cards.projectExists", { name: found.card.name }));
    try { await fs.mkdir(found.card.path, { recursive: true }); } // the user confirmed this folder on the card
    catch (e) { return bad(c, t("http.cards.folderCreateFailed", { error: (e as Error).message })); }
    const added = await addProject(found.card.name, found.card.path, {
      brief: found.card.brief,
      conventions: found.card.conventions,
      interview: draftInterview(found.card)
    });
    if (!added.ok) return bad(c, added.error);
  }
  await act(st => {
    const card: ChatProjectCard = { ...found.card, status: b.create ? "created" : "dismissed" };
    st.messages.update(b.id, { card, text: cardText(card) });
  });
  return json(c, 200, { ok: true });
});

/** A proposal with a draft opens in the Project tab like a finished interview, so the user reviews and applies it there. */
function draftInterview(card: ChatProjectCard): Interview | undefined {
  if (!card.draft) return undefined;
  const now = new Date().toISOString();
  return {
    status: "draft",
    turns: [],
    draft: {
      brief: card.brief,
      conventions: card.conventions ?? "",
      requirements: card.draft.requirements,
      agents: card.draft.agents,
      ...(card.draft.teams?.length ? { teams: card.draft.teams } : {})
    },
    startedAt: now,
    updatedAt: now
  };
}
