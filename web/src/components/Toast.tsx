import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ToastOpts = {
  /** "error" and "warn" stay longer and are announced assertively. */
  tone?: "error" | "warn";
  /** Technical detail (raw status, network text); kept as the tooltip and in the console. */
  detail?: string;
};
export type ShowToast = (text: string, opts?: ToastOpts) => void;

const ToastContext = createContext<ShowToast>(() => {});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ text: string } & ToastOpts>({ text: "" });
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback<ShowToast>((text, opts) => {
    setT({ text, ...opts });
    setShown(true);
    if (opts?.detail) console.warn(text, "-", opts.detail);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(false), opts?.tone ? 6000 : 2200);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        className={"toast" + (t.tone ? " " + t.tone : "") + (shown ? " show" : "")}
        role="status"
        aria-live={t.tone ? "assertive" : "polite"}
        title={t.detail}
      >{t.text}</div>
    </ToastContext.Provider>
  );
}
