import { useState } from "react";
import { t as tr } from "../../i18n";

const MAX_IDEA = 8000;

/** First step of the interview: the user describes the idea freely before the manager asks anything. */
export function InterviewIdea({ value, onChange, onStart, onClose }: {
  value: string;
  onChange: (v: string) => void;
  onStart: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const empty = !value.trim();

  const start = async () => {
    setBusy(true);
    try { await onStart(); } finally { setBusy(false); }
  };

  return (
    <div className="iv-idea">
      <div className="hint">{tr("interview.idea.hint")}</div>
      <textarea
        className="iv-idea-text"
        placeholder={tr("interview.idea.placeholder")}
        maxLength={MAX_IDEA}
        value={value}
        disabled={busy}
        autoFocus
        onChange={e => onChange(e.target.value)}
      />
      <div className="acts">
        <button type="button" className="btn pri" disabled={busy || empty} onClick={() => void start()}>{tr("interview.idea.start")}</button>
        <button type="button" className="btn" onClick={onClose}>{tr("interview.idea.close")}</button>
      </div>
    </div>
  );
}
