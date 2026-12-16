import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { StatusBar } from "../../components/StatusBar";
import { PLAN_BADGE, projectTasks } from "../../lib/projects";
import { t as tr } from "../../i18n";

/** One project in the projects grid; the selected one's details open below the grid. */
export function ProjectSummary({ project, selected, onSelect, onShowOnBoard }: {
  project: Project;
  selected: boolean;
  onSelect: (name: string) => void;
  onShowOnBoard: (name: string) => void;
}) {
  const { state } = useApp();
  const tasks = state ? projectTasks(state, project.name) : [];
  const pb = PLAN_BADGE[project.planStatus || "idle"];
  return (
    <div className={"psum" + (selected ? " on" : "")}>
      <div className="psh">
        <div className="pst">
          <h3>{project.name}</h3>
          <div className="path" title={project.path}>{project.path}</div>
        </div>
        <button type="button" className={"btn" + (selected ? " pri" : "")} onClick={() => onShowOnBoard(project.name)}>{tr("projects.showOnBoard")}</button>
      </div>
      {tasks.length ? <StatusBar tasks={tasks} /> : <div className="legend">{tr("projects.summary.noTasks")}</div>}
      <div className="psf">
        <span className={"bd " + pb.cls}>{pb.label}</span>
        <span className={"bd " + (project.git ? "ok" : "")}>{project.git ? tr("projects.git") : tr("projects.notGit")}</span>
        <button type="button" className="btn sm psel" aria-pressed={selected} onClick={() => onSelect(project.name)}>
          {selected ? tr("projects.summary.detailsOpen") : tr("projects.summary.openDetails")}
        </button>
      </div>
    </div>
  );
}
