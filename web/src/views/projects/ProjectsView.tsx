import { useState } from "react";
import { useApp } from "../../api/AppState";
import { DocDialog } from "./DocDialog";
import { NewProjectForm } from "./NewProjectForm";
import { ProjectCard } from "./ProjectCard";

export function ProjectsView({ onShowOnBoard }: { onShowOnBoard: (name: string) => void }) {
  const { state } = useApp();
  const [doc, setDoc] = useState<{ name: string; which: "roadmap" | "report" } | null>(null);
  if (!state) return null;
  const projects = Object.values(state.projects);
  return (
    <div className="scroll">
      <section className="view on">
        <div className="box">
          <div className="boxh"><h3>Yeni proje</h3><span className="sub">Bir proje klasörü ekleyin, gereksinimleri verin, üst ajan planı çıkarsın.</span></div>
          <NewProjectForm />
        </div>
        <div className="projlist">
          {projects.length
            ? projects.map(p => <ProjectCard key={p.name} project={p} onShowOnBoard={onShowOnBoard} onOpenDoc={(name, which) => setDoc({ name, which })} />)
            : <div className="empty">Henüz proje yok. Yukarıdan bir klasör ekleyin.</div>}
        </div>
        <DocDialog doc={doc} onClose={() => setDoc(null)} />
      </section>
    </div>
  );
}
