import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useApp } from "../api/AppState";
import { useToast } from "../components/Toast";
import { commandHints } from "../features/commands/commands";
import { useMic } from "../features/mic/useMic";
import { composerPlaceholder } from "../lib/message";

export function Composer({ project }: { project: string }) {
  const { state, act } = useApp();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hints = commandHints(text, state?.skills ?? {});
  const toast = useToast();
  const textRef = useRef(text);
  textRef.current = text;
  // Hints derive from `text`, so onChange only has to give the input focus back after a recording ends.
  const mic = useMic({ getText: () => textRef.current, setText, onChange: () => inputRef.current?.focus(), toast });

  // The box grows with the text (up to the CSS max-height), so a longer idea stays readable while it is written.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text]);

  // Enter sends, Shift+Enter adds a new line (not while an IME is composing a character).
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    mic.stop();
    if (!t) return;
    setText("");
    const extra = project ? { project } : {};
    if (t.startsWith("/")) void act("/api/command", { text: t, ...extra }, { quiet: true });
    else void act("/api/message", { to: "manager", text: t, ...extra }, { quiet: true });
  };

  return (
    <form className="compose" onSubmit={submit}>
      <div className="row"><span className="cap">ÜST AJANA YAZIYORSUNUZ</span><span className="empty">komut için / yazın (örn. /durum)</span></div>
      <div className={"cmdhints" + (hints.length ? " show" : "")}>
        {hints.map(h => (
          <div key={h.label} className={h.skill ? "sk" : undefined} onClick={() => { setText(h.insert); inputRef.current?.focus(); }}>
            <b>{h.label}</b><span>{h.hint}</span>
          </div>
        ))}
      </div>
      <div className="row2">
        <textarea ref={inputRef} className="inp" name="text" rows={1} placeholder={mic.busy ? "Çözümleniyor…" : composerPlaceholder(project)} required maxLength={8000} autoComplete="off" value={text} onKeyDown={onKeyDown} onChange={e => setText(e.target.value)} />
        <button
          className="mic" type="button" hidden={!mic.visible} disabled={mic.busy} onClick={mic.toggle}
          aria-label={mic.listening ? "Dinlemeyi bitir" : "Sesle yaz"} aria-pressed={mic.listening}
          title={mic.listening ? "Dinleniyor… bitirmek için tıklayın" : mic.whisper ? "Sesle yaz (Whisper)" : "Sesle yaz"}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" /></svg>
        </button>
        <button className="btn pri">Gönder<img src="/assets/send.svg" alt="" width={10.3} height={8.7} /></button>
      </div>
    </form>
  );
}
