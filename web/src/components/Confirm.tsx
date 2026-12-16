import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Dialog } from "./Dialog";
import { t } from "../i18n";

export type ConfirmOpts = { title?: string; message: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean };
export type PromptOpts = { title: string; label: string; confirmLabel?: string; placeholder?: string };

type Req =
  | { kind: "confirm"; opts: ConfirmOpts; done: (v: boolean) => void }
  | { kind: "prompt"; opts: PromptOpts; done: (v: string | null) => void };

type Api = {
  confirm: (o: ConfirmOpts | string) => Promise<boolean>;
  prompt: (o: PromptOpts) => Promise<string | null>;
};

const Ctx = createContext<Api>({ confirm: async () => false, prompt: async () => null });

/** Promise-based replacement for window.confirm(): resolves true only on the confirm button. */
export const useConfirm = () => useContext(Ctx).confirm;
/** Promise-based replacement for window.prompt(): resolves the trimmed text, or null when cancelled or empty. */
export const usePrompt = () => useContext(Ctx).prompt;

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Req | null>(null);
  // The open request, kept in step with `req` by the only two places that change it.
  const reqRef = useRef<Req | null>(null);

  // Created once so the context value never changes. A second request cancels the one still open instead of leaving its promise hanging.
  const [api] = useState<Api>(() => {
    const open = (r: Req) => {
      const prev = reqRef.current;
      if (prev) (prev.done as (v: false | null) => void)(prev.kind === "confirm" ? false : null);
      reqRef.current = r;
      setReq(r);
    };
    return {
      confirm: o => new Promise<boolean>(done => open({ kind: "confirm", opts: typeof o === "string" ? { message: o } : o, done })),
      prompt: o => new Promise<string | null>(done => open({ kind: "prompt", opts: o, done })),
    };
  });

  const finish = (value: boolean | string | null) => {
    const r = reqRef.current;
    if (!r) return;
    reqRef.current = null;
    setReq(null);
    if (r.kind === "confirm") r.done(value === true);
    else r.done(typeof value === "string" && value.trim() ? value.trim() : null);
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      <Dialog open={!!req} onClose={() => finish(req?.kind === "confirm" ? false : null)} className="small" label={req?.opts.title}>
        {req?.kind === "confirm" && <ConfirmBody opts={req.opts} onDone={finish} />}
        {req?.kind === "prompt" && <PromptBody opts={req.opts} onDone={finish} />}
      </Dialog>
    </Ctx.Provider>
  );
}

function ConfirmBody({ opts, onDone }: { opts: ConfirmOpts; onDone: (v: boolean) => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  // Destructive prompts start on "İptal" so a stray Enter cannot confirm them.
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { (opts.danger ? cancel : ok).current?.focus(); }, [opts.danger]);
  return (
    <>
      <h2>{opts.title ?? t("shell.confirm.title")}</h2>
      <p className="cdlg-msg">{opts.message}</p>
      <div className="row acts">
        <button type="button" ref={cancel} className="btn" onClick={() => onDone(false)}>{opts.cancelLabel ?? t("common.cancel")}</button>
        <button type="button" ref={ok} className={"btn " + (opts.danger ? "danger" : "pri")} onClick={() => onDone(true)}>{opts.confirmLabel ?? t("common.ok")}</button>
      </div>
    </>
  );
}

function PromptBody({ opts, onDone }: { opts: PromptOpts; onDone: (v: string | null) => void }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); onDone(text); };
  return (
    <form onSubmit={submit}>
      <h2>{opts.title}</h2>
      <label className="fld">
        <span>{opts.label}</span>
        <input className="inp" autoFocus value={text} placeholder={opts.placeholder} onChange={e => setText(e.target.value)} />
      </label>
      <div className="row acts">
        <button type="button" className="btn" onClick={() => onDone(null)}>{t("common.cancel")}</button>
        <button className="btn pri" disabled={!text.trim()}>{opts.confirmLabel ?? t("common.ok")}</button>
      </div>
    </form>
  );
}
