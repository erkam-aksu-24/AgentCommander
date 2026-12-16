import { useEffect, useRef, useState } from "react";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import { addedProject, shownProject } from "../../lib/projects";
import { DocDialog } from "./DocDialog";
import { NewProjectForm } from "./NewProjectForm";
import { ProjectCard } from "./ProjectCard";
import { ProjectSummary } from "./ProjectSummary";

// Kept at module level so the selected project survives view switches when this view unmounts.
let selectedProject = "";
// The sidebar filter last applied here: a remount must not override a pick made in this view.
let appliedFilter = "";

export function ProjectsView({ projFilter, onShowOnBoard, onOpenChat }: { projFilter: string; onShowOnBoard: (name: string) => void; onOpenChat: () => void }) {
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

  if (!state) return <Loading />;
  const shown = shownProject(names, selected, projFilter);
  const current = shown ? state.projects[shown] : undefined;
  return (
    <div className="scroll">
      <section className="view on">
        <div className="box newproj-box">
          <div className="boxh">
            <h3>Yeni proje oluştur</h3>
            <button type="button" className="btn" title="Üst ajanla sohbette fikrinizi anlatın; klasörü ve proje kaydını o önerir" onClick={onOpenChat}>
              <img src="/assets/chat.svg" alt="" width={14} height={14} />Konuşarak tanımla
            </button>
          </div>
          <NewProjectForm />
        </div>
        {names.length > 0 ? (
          <div className="projgrid">
            {names.map(n => (
              <ProjectSummary key={n} project={state.projects[n]!} selected={n === shown} onSelect={setSelected} onShowOnBoard={onShowOnBoard} />
            ))}
          </div>
        ) : <div className="empty">Henüz proje yok. Yukarıdan bir klasör ekleyin.</div>}
        {current && (
          <div className="projlist">
            <ProjectCard key={shown} project={current} onShowOnBoard={onShowOnBoard} onOpenDoc={(name, which) => setDoc({ name, which })} />
          </div>
        )}
        <DocDialog doc={doc} onClose={() => setDoc(null)} />
      </section>
    </div>
  );
}
