import { useState } from "react";
import { Loading } from "../../components/Loading";
import { useApp } from "../../api/AppState";
import { projectNames, validProjectFilter } from "../../lib/derive";
import { t as tr } from "../../i18n";
import { DocDialog } from "./DocDialog";
import { ProjectCard } from "./ProjectCard";

type Props = { projFilter: string; onShowOnBoard: (name: string) => void; onOpenList: () => void; onNew: () => void };

/** Details of the project picked in the left list. */
export function ProjectsView({ projFilter, onShowOnBoard, onOpenList, onNew }: Props) {
  const { state } = useApp();
  const [doc, setDoc] = useState<{ name: string; which: "roadmap" | "report" } | null>(null);
  if (!state) return <Loading />;
  const name = validProjectFilter(state, projFilter);
  const any = projectNames(state).active.length > 0;
  return (
    <div className="scroll">
      <section className="view on">
        {name ? (
          <ProjectCard key={name} project={state.projects[name]!} onShowOnBoard={onShowOnBoard} onOpenDoc={(n, which) => setDoc({ name: n, which })} />
        ) : (
          <div className="row">
            <span className="empty">{tr(any ? "projects.view.pick" : "projects.view.empty")}</span>
            <button type="button" className="btn" onClick={any ? onOpenList : onNew}>{any ? tr("projects.view.openList") : tr("shell.projects.add")}</button>
          </div>
        )}
        <DocDialog doc={doc} onClose={() => setDoc(null)} />
      </section>
    </div>
  );
}
