import type { ChatProjectCard, Message } from "../api/types";
import { t } from "../i18n";

/**
 * A question card is open until it is answered or the user writes anything else in the same conversation afterwards
 * (then the manager reads that message instead, like a dismissed question in Claude Code). Mirrors the server check.
 */
export function questionsOpen(messages: Message[], index: number, me: string): boolean {
  const m = messages[index];
  if (m?.card?.type !== "questions" || m.card.answers) return false;
  const conv = m.project ?? null;
  return !messages.slice(index + 1).some(x => x.from === me && (x.project ?? null) === conv);
}

/** Manager questions still waiting for the user's answer: the badge on the Mesajlar button. */
export const openQuestionCount = (messages: Message[], me: string): number =>
  messages.filter((_, i) => questionsOpen(messages, i, me)).length;

/** Short Turkish summary of what a project proposal will create. */
export function proposalSummary(card: ChatProjectCard): string {
  if (!card.draft) return t("chat.proposal.summary");
  const teams = card.draft.teams?.length ?? 0;
  return t("chat.proposal.summaryDraft") + (teams ? t("chat.proposal.summaryTeams", { count: teams }) : "");
}
