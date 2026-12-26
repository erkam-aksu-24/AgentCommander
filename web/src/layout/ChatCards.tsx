import { useState } from "react";
import { useApp } from "../api/AppState";
import type { ChatProjectCard, ChatQuestionsCard } from "../api/types";
import { proposalSummary } from "../lib/cards";
import { allAnswered, answersBody, answerSummary, pickOption, setOther, type AnswerDraft } from "../lib/interview";
import { t } from "../i18n";

// Unsaved choices per message id, so they survive re-renders of the live feed and panel switches.
const drafts = new Map<number, AnswerDraft>();

/** The manager's multiple-choice questions in chat: pick options or type a free answer, then send them as one message. */
export function QuestionsCard({ id, card, open }: { id: number; card: ChatQuestionsCard; open: boolean }) {
  const { act } = useApp();
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const draft = drafts.get(id) ?? {};
  const answers = new Map((card.answers ?? []).map(a => [a.questionId, a]));

  const update = (next: AnswerDraft) => {
    drafts.set(id, next);
    bump(n => n + 1);
  };

  const send = async () => {
    setBusy(true);
    try {
      const r = await act("/api/message/answer", { id, answers: answersBody(card.questions, draft) }, { quiet: true });
      if (r) drafts.delete(id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ccard">
      {card.questions.map(q => {
        const entry = draft[q.id] ?? { selected: [], other: "" };
        return (
          <div key={q.id} className="ccard-q">
            <div className="iv-qh"><span className="ivh">{q.header}</span><span className="iv-qt">{q.text}</span></div>
            {open ? (
              <>
                <div className="iv-opts">
                  {q.options.map(opt => {
                    const checked = entry.selected.includes(opt.label);
                    return (
                      <label key={opt.label} className={"iv-opt" + (checked ? " sel-on" : "")}>
                        <input
                          type={q.multi ? "checkbox" : "radio"}
                          name={"card" + id + ":" + q.id}
                          checked={checked}
                          disabled={busy}
                          onChange={() => update(pickOption(draft, q, opt.label))}
                        />
                        <span className="iv-opt-body">
                          <span className="iv-opt-lbl">{opt.label}{opt.recommended ? <span className="iv-rec">{t("chat.questions.recommended")}</span> : null}</span>
                          {opt.description ? <span className="hint iv-opt-desc">{opt.description}</span> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
                <input
                  type="text"
                  className="inp ccard-other"
                  placeholder={t("chat.questions.otherPlaceholder")}
                  maxLength={500}
                  value={entry.other}
                  disabled={busy}
                  onChange={e => update(setOther(draft, q, e.target.value))}
                />
              </>
            ) : (
              <div className="ccard-ans">{card.answers ? answerSummary(q, answers.get(q.id)) : q.options.map(o => o.label).join(" · ")}</div>
            )}
          </div>
        );
      })}
      {open ? (
        <div className="ccard-acts">
          <button type="button" className="btn pri sm" disabled={busy || !allAnswered(card.questions, draft)} onClick={() => void send()}>{t("common.send")}</button>
          <span className="hint">{t("chat.questions.freeText")}</span>
        </div>
      ) : (
        !card.answers && <div className="hint">{t("chat.questions.unanswered")}</div>
      )}
    </div>
  );
}

/** A project the manager proposed: nothing is created until the user clicks "Oluştur". */
export function ProjectProposalCard({ id, card, onOpenProject }: { id: number; card: ChatProjectCard; onOpenProject: (name: string) => void }) {
  const { act } = useApp();
  const [busy, setBusy] = useState(false);

  const decide = async (create: boolean) => {
    setBusy(true);
    try { await act("/api/message/project", { id, create }, { quiet: true }); } finally { setBusy(false); }
  };

  return (
    <div className="ccard">
      <div className="ccard-title">{t("chat.proposal.title", { name: card.name })}</div>
      <div className="ccard-path">{card.path}</div>
      <details className="ccard-brief"><summary>{t("chat.proposal.brief")}</summary><div>{card.brief}</div></details>
      <div className="hint">{proposalSummary(card)}</div>
      {card.status === "created" ? (
        <div className="ccard-acts">
          <span className="ccard-ok">{t("chat.proposal.created")}</span>
          <button type="button" className="btn sm" onClick={() => onOpenProject(card.name)}>{t("chat.proposal.goToProjects")}</button>
          {card.draft ? <span className="hint">{t("chat.proposal.draftHint")}</span> : null}
        </div>
      ) : card.status === "dismissed" ? (
        <div className="hint">{t("chat.proposal.dismissed")}</div>
      ) : (
        <div className="ccard-acts">
          <button type="button" className="btn pri sm" disabled={busy} onClick={() => void decide(true)}>{t("common.create")}</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => void decide(false)}>{t("common.dismiss")}</button>
        </div>
      )}
    </div>
  );
}
