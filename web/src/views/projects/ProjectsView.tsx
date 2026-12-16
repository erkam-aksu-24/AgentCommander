import { useEffect, useState } from "react";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import { addedProject, shownProject } from "../../lib/projects";
import { t as tr } from "../../i18n";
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
  // A sidebar filter not yet applied here selects its project, on mount and whenever it changes.
  const [selected, setSelected] = useState(() => (projFilter && projFilter !== appliedFilter ? projFilter : selectedProject));
  const [shownFilter, setShownFilter] = useState(projFilter);
  if (shownFilter !== projFilter) {
    setShownFilter(projFilter);
    if (projFilter) setSelected(projFilter);
  }
  useEffect(() => { selectedProject = selected; }, [selected]);
  useEffect(() => { appliedFilter = projFilter; }, [projFilter]);
  const names = state ? Object.keys(state.projects) : [];
  // A project that appears while this view is open (not the first load) becomes the selected one.
  const [prevNames, setPrevNames] = useState(names);
  if (names.join("\n") !== prevNames.join("\n")) {
    setPrevNames(names);
    const added = addedProject(prevNames, names);
    if (added) setSelected(added);
  }

  if (!state) return <Loading />;
  const shown = shownProject(names, selected, projFilter);
  const current = shown ? state.projects[shown] : undefined;
  return (
    <div className="scroll">
      <section className="view on">
        <div className="box newproj-box">
          <div className="boxh">
            <h3>{tr("projects.view.newTitle")}</h3>
            <button type="button" className="btn" title={tr("projects.view.defineByChatTitle")} onClick={onOpenChat}>
              <img src="/assets/chat.svg" alt="" width={14} height={14} />{tr("projects.view.defineByChat")}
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
        ) : <div className="empty">{tr("projects.view.empty")}</div>}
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
