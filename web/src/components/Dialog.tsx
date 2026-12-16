import { useEffect, useRef, type ReactNode } from "react";

// onClose fires only when the user closes the dialog (Esc, form method="dialog"), not when `open` goes false.
// A late close event of an earlier dialog session must not close one that was reopened meanwhile (it is open again by then).
export function Dialog({ open, onClose, children, className, label }: { open: boolean; onClose: () => void; children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return <dialog ref={ref} className={className} aria-label={label} onClose={() => { if (openRef.current && !ref.current?.open) onClose(); }}>{open && children}</dialog>;
}
