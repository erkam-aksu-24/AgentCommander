import { useState } from "react";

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
      <div className="hint">Önce fikrini kendi cümlelerinle anlat. Üst ajan bunu okuyup sadece eksik ya da belirsiz kalan yerleri soracak.</div>
      <textarea
        className="iv-idea-text"
        placeholder="Ne yapmak istiyorsun? Kimler kullanacak, neler yapabilmeli, aklındaki teknoloji ya da kısıtlar…"
        maxLength={MAX_IDEA}
        value={value}
        disabled={busy}
        autoFocus
        onChange={e => onChange(e.target.value)}
      />
      <div className="acts">
        <button type="button" className="btn pri" disabled={busy || empty} onClick={() => void start()}>Başla</button>
        <button type="button" className="btn" onClick={onClose}>Kapat</button>
      </div>
    </div>
  );
}
