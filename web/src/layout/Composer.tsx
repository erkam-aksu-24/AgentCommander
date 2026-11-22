import { useRef, useState, type FormEvent } from "react";
import { useApp } from "../api/AppState";
import { commandHints } from "../features/commands/commands";

export function Composer() {
  const { state, act } = useApp();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const hints = commandHints(text, state?.skills ?? {});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText("");
    if (t.startsWith("/")) void act("/api/command", { text: t }, { quiet: true });
    else void act("/api/message", { to: "manager", text: t }, { quiet: true });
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
        <input ref={inputRef} className="inp" name="text" placeholder="Üst ajana yazın veya / ile komut verin..." required maxLength={8000} autoComplete="off" value={text} onChange={e => setText(e.target.value)} />
        <button className="btn pri">Gönder<img src="/assets/send.svg" alt="" width={10.3} height={8.7} /></button>
      </div>
    </form>
  );
}
