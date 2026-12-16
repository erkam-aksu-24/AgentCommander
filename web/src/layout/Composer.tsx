import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useApp } from "../api/AppState";
import { useToast } from "../components/Toast";
import { commandHints } from "../features/commands/commands";
import { useMic } from "../features/mic/useMic";
import { composerPlaceholder } from "../lib/message";
import { t } from "../i18n";

export function Composer({ project }: { project: string }) {
  const { state, act } = useApp();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hints = commandHints(text, state?.skills ?? {});
  const listId = useId();
  // Arrow-key selection inside the hint list; -1 means none, so Enter still sends the message.
  const [activeRaw, setActive] = useState(-1);
  const active = activeRaw < hints.length ? activeRaw : -1;
  const optId = (i: number) => listId + "-" + i;
  const toast = useToast();
  // Hints derive from `text`, so onChange only has to give the input focus back after a recording ends.
  const mic = useMic({ getText: () => text, setText, onChange: () => inputRef.current?.focus(), toast });

  // The box grows with the text (up to the CSS max-height), so a longer idea stays readable while it is written.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text]);

  // Enter sends, Shift+Enter adds a new line (not while an IME is composing a character).
  const pickHint = (i: number) => {
    setText(hints[i].insert);
    setActive(-1);
    inputRef.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (hints.length && !e.nativeEvent.isComposing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = hints.length;
        setActive(a => (e.key === "ArrowDown" ? (a + 1) % n : (a <= 0 ? n - 1 : a - 1)));
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && active >= 0) { e.preventDefault(); pickHint(active); return; }
      if (e.key === "Escape" && active >= 0) { e.preventDefault(); setActive(-1); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    mic.stop();
    if (!body) return;
    setText("");
    const extra = project ? { project } : {};
    if (body.startsWith("/")) void act("/api/command", { text: body, ...extra }, { quiet: true });
    else void act("/api/message", { to: "manager", text: body, ...extra }, { quiet: true });
  };

  return (
    <form className="compose" onSubmit={submit}>
      <div className="row"><span className="cap">{t("shell.composer.caption")}</span><span className="empty">{t("shell.composer.hintLine")}</span></div>
      <div id={listId} className={"cmdhints" + (hints.length ? " show" : "")} role="listbox" aria-label={t("shell.composer.suggestions")} hidden={!hints.length}>
        {hints.map((h, i) => (
          <button
            key={h.label} type="button" role="option" id={optId(i)} tabIndex={-1} aria-selected={i === active}
            className={(h.skill ? "sk" : "") + (i === active ? " act" : "")} onClick={() => pickHint(i)}
          >
            <b>{h.label}</b><span>{h.hint}</span>
          </button>
        ))}
      </div>
      <div className="row2">
        <textarea ref={inputRef} className="inp" name="text" aria-label={t("shell.composer.messageLabel")} aria-controls={hints.length ? listId : undefined} aria-activedescendant={active >= 0 ? optId(active) : undefined} rows={1} placeholder={mic.busy ? t("shell.composer.transcribing") : composerPlaceholder(project)} required maxLength={8000} autoComplete="off" value={text} onKeyDown={onKeyDown} onChange={e => { setText(e.target.value); setActive(-1); }} />
        <button
          className="mic" type="button" hidden={!mic.visible} disabled={mic.busy} onClick={mic.toggle}
          aria-label={mic.listening ? t("shell.composer.stopListening") : t("shell.composer.dictate")} aria-pressed={mic.listening}
          title={mic.listening ? t("shell.composer.listeningTitle") : mic.whisper ? t("shell.composer.dictateWhisper") : t("shell.composer.dictate")}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4" /></svg>
        </button>
        <button className="btn pri">{t("common.send")}<img src="/assets/send.svg" alt="" width={10.3} height={8.7} /></button>
      </div>
    </form>
  );
}
