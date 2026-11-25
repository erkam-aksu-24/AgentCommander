import { useEffect, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { Markdown } from "../../components/Markdown";

type Doc = { name: string; which: "roadmap" | "report" };
type Loaded = { state: "loading" } | { state: "missing" } | { state: "ok"; file: string; content: string };

export function DocDialog({ doc, onClose }: { doc: Doc | null; onClose: () => void }) {
  const [res, setRes] = useState<Loaded>({ state: "loading" });
  const name = doc?.name, which = doc?.which;
  useEffect(() => {
    if (!name || !which) return;
    // The abort flag keeps a slow answer for a previous document from overwriting the new one.
    let stale = false;
    setRes({ state: "loading" });
    (async () => {
      try {
        const r = await fetch("/api/project/roadmap?name=" + encodeURIComponent(name) + "&which=" + which);
        const j = r.ok ? await r.json() : null;
        if (!stale) setRes(j ? { state: "ok", file: j.file, content: j.content } : { state: "missing" });
      } catch {
        if (!stale) setRes({ state: "missing" });
      }
    })();
    return () => { stale = true; };
  }, [name, which]);

  const label = which === "report" ? "Rapor" : "Yol haritası";
  return (
    <Dialog open={!!doc} onClose={onClose}>
      <h2>{name + " · " + label}</h2>
      {res.state === "loading" ? <div className="empty">Yükleniyor…</div>
        : res.state === "missing" ? <div className="empty">{label + " henüz yok. " + (which === "roadmap" ? 'Önce "Planla" deyin.' : "Tüm görevler bitince üst ajan yazar.")}</div>
        : <><div className="meta">{".collab/" + res.file}</div><Markdown text={res.content} /></>}
      <div className="acts"><button className="btn" onClick={onClose}>Kapat</button></div>
    </Dialog>
  );
}
