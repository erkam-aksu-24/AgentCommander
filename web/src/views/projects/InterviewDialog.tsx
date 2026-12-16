import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { answerSummary } from "../../lib/interview";
import { clearDraftEdit, InterviewDraft } from "./InterviewDraft";
import { InterviewIdea } from "./InterviewIdea";
import { clearAnswerDrafts, InterviewQuestions } from "./InterviewQuestions";

export function InterviewDialog({ project, open, idea, onIdeaChange, onStarted, onClose, onApplied }: {
  project: Project;
  open: boolean;
  idea: string;
  onIdeaChange: (v: string) => void;
  onStarted: () => void;
  onClose: () => void;
  onApplied?: () => void;
}) {
  const { act } = useApp();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const iv = project.interview;
  const answeredTurns = iv ? iv.turns.filter(t => t.answers !== undefined) : [];

  const cancel = async () => {
    if (!await confirm({ title: "Konuşmayı sil", message: "Konuşma silinsin mi? Yazılan cevaplar kaybolur.", confirmLabel: "Sil", danger: true })) return;
    setBusy(true);
    try {
      const r = await act("/api/project/interview/cancel", { name: project.name }, { quiet: true });
      if (r) {
        clearAnswerDrafts(project.name);
        clearDraftEdit(project.name);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  // The idea is saved as the project brief by the start call itself, so the manager never asks before it has read it.
  const start = async () => {
    clearAnswerDrafts(project.name);
    clearDraftEdit(project.name);
    const r = await act("/api/project/interview/start", { name: project.name, brief: idea }, { quiet: true });
    if (r) onStarted();
  };

  const retry = async () => {
    setBusy(true);
    try {
      await act("/api/project/interview/retry", { name: project.name }, { quiet: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose}>
      <h2>{"Proje: " + project.name + " · Konuşarak tanımla"}</h2>
      {!iv ? (
        <InterviewIdea value={idea} onChange={onIdeaChange} onStart={start} onClose={onClose} />
      ) : (
        <>
          {project.brief ? (
            <details className="iv-hist">
              <summary>Fikrin</summary>
              <div className="iv-idea-sum">{project.brief}</div>
            </details>
          ) : null}
          {answeredTurns.length > 0 && (
            <details className="iv-hist">
              <summary>{"Geçmiş (" + answeredTurns.length + " tur)"}</summary>
              {answeredTurns.map((turn, idx) => {
                const byId = new Map((turn.answers ?? []).map(a => [a.questionId, a]));
                return (
                  <div key={idx} className="iv-hturn">
                    <div className="meta"><b>{(idx + 1) + ". tur"}</b></div>
                    {turn.questions.map(q => (
                      <div key={q.id} className="iv-hitem">
                        <span className="ivh">{q.header}</span>
                        <span className="iv-hq">{q.text}</span>
                        <span className="iv-ha">{answerSummary(q, byId.get(q.id))}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </details>
          )}
          {iv.status === "thinking" && (
            <>
              <div className="iv-think">
                <span className="spin" />
                <span>Düşünüyor…</span>
              </div>
              <div className="acts">
                <button type="button" className="btn bad" disabled={busy} onClick={() => void cancel()}>Vazgeç</button>
                <button type="button" className="btn" onClick={onClose}>Kapat</button>
              </div>
            </>
          )}
          {iv.status === "asking" && (
            <InterviewQuestions project={project} iv={iv} onCancel={cancel} onClose={onClose} />
          )}
          {iv.status === "draft" && (
            <InterviewDraft project={project} iv={iv} onCancel={cancel} onClose={onClose} onApplied={onApplied} />
          )}
          {iv.status === "error" && (
            <>
              <div className="iv-err">{iv.error || "Bir hata oluştu."}</div>
              <div className="acts">
                <button type="button" className="btn pri" disabled={busy} onClick={() => void retry()}>Tekrar dene</button>
                <button type="button" className="btn bad" disabled={busy} onClick={() => void cancel()}>Vazgeç</button>
                <button type="button" className="btn" onClick={onClose}>Kapat</button>
              </div>
            </>
          )}
        </>
      )}
    </Dialog>
  );
}
