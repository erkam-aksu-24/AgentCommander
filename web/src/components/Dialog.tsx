import { useEffect, useRef, type ReactNode } from "react";

// onClose fires only when the user closes the dialog (Esc, form method="dialog"), not when `open` goes false.
export function Dialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return <dialog ref={ref} onClose={() => { if (openRef.current) onClose(); }}>{open && children}</dialog>;
}
