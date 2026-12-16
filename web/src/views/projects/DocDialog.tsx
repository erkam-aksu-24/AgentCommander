import { useEffect, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { Markdown } from "../../components/Markdown";
import { t as tr } from "../../i18n";

type Doc = { name: string; which: "roadmap" | "report" };
type Loaded = { name: string; which: string } & ({ state: "missing" } | { state: "ok"; file: string; content: string });

export function DocDialog({ doc, onClose }: { doc: Doc | null; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const name = doc?.name, which = doc?.which;
  // Closing forgets the result, so reopening the same document shows "Yükleniyor…" until the refetch lands.
  if ((!name || !which) && loaded) setLoaded(null);
  useEffect(() => {
    if (!name || !which) return;
    // The abort flag keeps a slow answer for a previous document from overwriting the new one.
    let stale = false;
    (async () => {
      try {
        const r = await fetch("/api/project/roadmap?name=" + encodeURIComponent(name) + "&which=" + which);
        const j = r.ok ? await r.json() : null;
        if (!stale) setLoaded(j ? { name, which, state: "ok", file: j.file, content: j.content } : { name, which, state: "missing" });
      } catch {
        if (!stale) setLoaded({ name, which, state: "missing" });
      }
    })();
    return () => { stale = true; };
  }, [name, which]);

  // A result for another document counts as still loading, so no frame shows old content under a new title.
  const res = loaded && loaded.name === name && loaded.which === which ? loaded : null;
  const label = which === "report" ? tr("projects.doc.report") : tr("projects.doc.roadmap");
  return (
    <Dialog open={!!doc} onClose={onClose}>
      <h2>{name + " · " + label}</h2>
      {!res ? <div className="empty">{tr("projects.doc.loading")}</div>
        : res.state === "missing" ? <div className="empty">{tr("projects.doc.missing", { label }) + (which === "roadmap" ? tr("projects.doc.missingRoadmap") : tr("projects.doc.missingReport"))}</div>
        : <><div className="meta">{".collab/" + res.file}</div><Markdown text={res.content} /></>}
      <div className="acts"><button className="btn" onClick={onClose}>{tr("projects.doc.close")}</button></div>
    </Dialog>
  );
}
