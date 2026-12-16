import { useState } from "react";
import { t as tr } from "../../i18n";
import { useApp } from "../../api/AppState";
import type { Interview, Project } from "../../api/types";
import { allAnswered, answersBody, pickOption, setOther, type AnswerDraft } from "../../lib/interview";

// Unsaved answers per "<project>#<startedAt>#<turnCount>" so selections survive dialog close and view switches.
const answerDrafts = new Map<string, AnswerDraft>();

export function clearAnswerDrafts(projectName: string): void {
  const prefix = projectName + "#";
  for (const key of [...answerDrafts.keys()]) {
    if (key.startsWith(prefix)) answerDrafts.delete(key);
  }
}

export function InterviewQuestions({ project, iv, onCancel, onClose }: {
  project: Project;
  iv: Interview;
  onCancel?: () => Promise<void> | void;
  onClose?: () => void;
}) {
  const { act } = useApp();
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);

  const key = project.name + "#" + iv.startedAt + "#" + iv.turns.length;
  const draft = answerDrafts.get(key) ?? {};
  const turn = iv.turns.at(-1);
  const questions = turn?.questions ?? [];

  const update = (next: AnswerDraft) => {
    answerDrafts.set(key, next);
    bump(n => n + 1);
  };

  const submit = async (finish: boolean) => {
    setBusy(true);
    try {
      const body = finish
        ? { name: project.name, answers: answersBody(questions, draft), finish: true }
        : { name: project.name, answers: answersBody(questions, draft) };
      const r = await act("/api/project/interview/answer", body, { quiet: true });
      if (r) answerDrafts.delete(key);
    } finally {
      setBusy(false);
    }
  };

  const ready = questions.length > 0 && allAnswered(questions, draft);

  return (
    <div className="iv-qs">
      {questions.map(q => {
        const entry = draft[q.id] ?? { selected: [], other: "" };
        return (
          <div key={q.id} className="box iv-q">
            <div className="iv-qh">
              <span className="ivh">{q.header}</span>
              <span className="iv-qt">{q.text}</span>
            </div>
            <div className="iv-opts">
              {q.options.map(opt => {
                const checked = entry.selected.includes(opt.label);
                return (
                  <label key={opt.label} className={"iv-opt" + (checked ? " sel-on" : "")}>
                    <input
                      type={q.multi ? "checkbox" : "radio"}
                      name={project.name + ":" + q.id}
                      checked={checked}
                      disabled={busy}
                      onChange={() => update(pickOption(draft, q, opt.label))}
                    />
                    <span className="iv-opt-body">
                      <span className="iv-opt-lbl">
                        {opt.label}
                        {opt.recommended ? <span className="iv-rec">{tr("interview.questions.recommended")}</span> : null}
                      </span>
                      {opt.description ? <span className="hint iv-opt-desc">{opt.description}</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
            <label className="iv-other">
              <span>{tr("interview.questions.otherLabel")}</span>
              <input
                type="text"
                className="inp"
                maxLength={500}
                value={entry.other}
                disabled={busy}
                onChange={e => update(setOther(draft, q, e.target.value))}
              />
            </label>
          </div>
        );
      })}
      <div className="acts">
        <button type="button" className="btn pri" disabled={busy || !ready} onClick={() => void submit(false)}>{tr("interview.questions.submit")}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void submit(true)}>{tr("interview.questions.enough")}</button>
        {onCancel ? <button type="button" className="btn bad" disabled={busy} onClick={() => void onCancel()}>{tr("interview.questions.cancel")}</button> : null}
        {onClose ? <button type="button" className="btn" onClick={onClose}>{tr("interview.questions.close")}</button> : null}
      </div>
    </div>
  );
}
