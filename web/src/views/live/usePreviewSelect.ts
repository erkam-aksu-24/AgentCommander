import { useEffect, useRef, useState } from "react";
import { previewNote } from "../../lib/live";

export type Preview = { url: string; note: string; suggested: string; reselect: () => void };

type Selected = { url: string; note: string; suggested: string };

// Resolves the project preview URL for a source. An external address (ext) bypasses the request.
export function usePreviewSelect(src: string, ext: string): Preview {
  const [sel, setSel] = useState<Selected>({ url: "", note: "", suggested: "" });
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (ext || !src) return;
    const mine = ++seq.current;
    (async () => {
      try {
        const r = await fetch("/api/preview/select", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ src }),
        });
        const j = await r.json().catch(() => ({}));
        if (mine !== seq.current) return;
        if (!r.ok) {
          setSel(p => ({ ...p, url: "", note: j.error || "Önizleme açılamadı" }));
          return;
        }
        setSel(p => ({
          url: j.url,
          suggested: j.suggestedUrl || p.suggested,
          note: previewNote(!!j.hasIndex, j.suggestedUrl ?? ""),
        }));
      } catch {
        if (mine === seq.current) setSel(p => ({ ...p, note: "Önizleme sunucusuna ulaşılamadı" }));
      }
    })();
    return () => { seq.current++; };
  }, [src, ext, nonce]);

  const reselect = () => setNonce(n => n + 1);
  return ext ? { url: ext, note: "", suggested: sel.suggested, reselect } : { ...sel, reselect };
}
