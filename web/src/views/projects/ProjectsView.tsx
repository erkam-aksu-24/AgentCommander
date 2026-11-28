import { useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { addedProject, shownProject } from "../../lib/projects";
import { DocDialog } from "./DocDialog";
import { NewProjectForm } from "./NewProjectForm";
import { ProjectCard } from "./ProjectCard";

// Kept at module level so the selected project survives view switches when this view unmounts.
let selectedProject = "";
// The sidebar filter last applied here: a remount must not override a pick made in this view.
let appliedFilter = "";

export function ProjectsView({ projFilter, onShowOnBoard }: { projFilter: string; onShowOnBoard: (name: string) => void }) {
  const { state } = useApp();
  const [doc, setDoc] = useState<{ name: string; which: "roadmap" | "report" } | null>(null);
  const [selected, setSelectedState] = useState(() => selectedProject);
  const setSelected = (name: string) => {
    selectedProject = name;
    setSelectedState(name);
  };
  const prevNames = useRef<string[]>([]);
  const names = state ? Object.keys(state.projects) : [];

  useEffect(() => {
    if (projFilter && projFilter !== appliedFilter) setSelected(projFilter);
    appliedFilter = projFilter;
  }, [projFilter]);

  useEffect(() => {
    const added = addedProject(prevNames.current, names);
    prevNames.current = names;
    if (added) setSelected(added);
  });

  if (!state) return null;
  const shown = shownProject(names, selected, projFilter);
  const current = shown ? state.projects[shown] : undefined;
  return (
    <div className="scroll">
      <section className="view on">
        <div className="box">
          <div className="boxh"><h3>Yeni proje</h3><span className="sub">Bir proje klasörü ekleyin, gereksinimleri verin, üst ajan planı çıkarsın.</span></div>
          <NewProjectForm />
        </div>
        {names.length > 0 && (
          <div className="projpick">
            <label htmlFor="projPick">Proje</label>
            <select id="projPick" className="sel" aria-label="Proje" value={shown} onChange={e => setSelected(e.target.value)}>
              {names.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <span className="empty">{names.length + " proje"}</span>
          </div>
        )}
        <div className="projlist">
          {current
            ? <ProjectCard key={shown} project={current} onShowOnBoard={onShowOnBoard} onOpenDoc={(name, which) => setDoc({ name, which })} />
            : <div className="empty">Henüz proje yok. Yukarıdan bir klasör ekleyin.</div>}
        </div>
        <DocDialog doc={doc} onClose={() => setDoc(null)} />
      </section>
    </div>
  );
}
