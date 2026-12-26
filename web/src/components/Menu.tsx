import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useDismiss } from "../lib/useDismiss";

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean };

/** Three-dot button with a small menu. Focus moves into the menu and back to the button. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const buttons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];

  // Focus goes back only if it is still in here: a press elsewhere keeps its own target.
  const close = useCallback(() => {
    if (wrap.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);
  useDismiss(wrap, open, close);

  useEffect(() => {
    if (!open) return;
    // The box can reach below the scrolling panel on the last rows.
    box.current?.scrollIntoView({ block: "nearest" });
    box.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent) => {
    // Tab continues from the button, not from an item that is about to unmount.
    if (e.key === "Tab") { close(); return; }
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    all[(next + all.length) % all.length]?.focus();
  };

  return (
    <div className="menu" ref={wrap}>
      <button type="button" ref={trigger} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.4" /><circle cx="8" cy="8" r="1.4" /><circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {open && (
        <div className="menubox" role="menu" aria-label={label} ref={box} onKeyDown={onKey}>
          {items.map(i => (
            // The button gets the focus before onSelect runs, so a confirm dialog gives it back there.
            <button key={i.label} type="button" role="menuitem" tabIndex={-1} className={i.danger ? "danger" : undefined} onClick={() => { close(); i.onSelect(); }}>{i.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
