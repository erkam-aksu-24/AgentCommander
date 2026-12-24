import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { interviewStatusText } from "../../lib/interview";
import { PLAN_BADGE, projectTasks } from "../../lib/projects";
import { t as tr } from "../../i18n";
import { FilesSection } from "./FilesSection";
import { GateSection } from "./GateSection";
import { InterviewDialog } from "./InterviewDialog";
import { PlanSection } from "./PlanSection";
import { ProjectStats } from "./ProjectStats";

// Unsaved drafts per project name. They live outside the component because the projects view
// unmounts on every view switch; the old UI kept them page-global the same way.
const briefDrafts = new Map<string, string>();
const conventionsDrafts = new Map<string, string>();

// null = no edit yet: the textarea shows the server value. Setting null forgets the draft.
function useDraft(store: Map<string, string>, name: string): [string | null, (v: string | null) => void] {
  const [value, setValue] = useState<string | null>(() => store.get(name) ?? null);
  const set = (v: string | null) => {
    if (v === null) store.delete(name);
    else store.set(name, v);
    setValue(v);
  };
  return [value, set];
}

export function ProjectCard({ project, onShowOnBoard, onOpenDoc }: {
  project: Project;
  onShowOnBoard: (name: string) => void;
  onOpenDoc: (name: string, which: "roadmap" | "report") => void;
}) {
  const { state, act } = useApp();
  const confirm = useConfirm();
  const [brief, setBrief] = useDraft(briefDrafts, project.name);
  const [conventions, setConventions] = useDraft(conventionsDrafts, project.name);
  const [interviewOpen, setInterviewOpen] = useState(false);
  const pb = PLAN_BADGE[project.planStatus || "idle"];
  const tasks = state ? projectTasks(state, project.name) : [];

  // The dialog opens on the idea step; the manager starts only after the user has written the idea there.
  const openInterview = () => setInterviewOpen(true);

  return (
    <div className="proj">
      <div className="ph">
        <div>
          <h3>{project.name}<span className={"bd " + (project.git ? "ok" : "")}>{project.git ? tr("projects.git") : tr("projects.notGit")}</span><span className={"bd " + pb.cls}>{pb.label}</span></h3>
          <div className="path">{project.path}</div>
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => onShowOnBoard(project.name)}>{tr("projects.showOnBoard")}</button>
          <button className="btn sm bad" onClick={async () => { if (await confirm({ title: tr("projects.card.removeTitle"), message: tr("projects.card.removeMessage", { name: project.name }), confirmLabel: tr("projects.card.remove"), danger: true })) void act("/api/project/delete", { name: project.name }, { quiet: true }); }}>{tr("projects.card.remove")}</button>
        </div>
      </div>
      <div className="row">
        <button type="button" className="btn sm" onClick={openInterview}>
          {project.interview ? tr("projects.card.backToChat") : tr("projects.card.defineByChat")}
        </button>
        {project.interview && <span className="empty">{interviewStatusText(project.interview)}</span>}
      </div>
      <div>
        <div className="sec">{tr("projects.card.wantTitle")}</div>
        <textarea placeholder={tr("projects.card.briefPlaceholder")} value={brief ?? project.brief ?? ""} onChange={e => setBrief(e.target.value)} />
        <div className="row after">
          <button className="btn sm" onClick={async () => { const r = await act("/api/project/brief", { name: project.name, brief: brief ?? project.brief ?? "" }); if (r) setBrief(null); }}>{tr("projects.card.saveBrief")}</button>
          <span className="hint">{tr("projects.card.briefHint")}</span>
        </div>
      </div>
      <div>
        <div className="sec">{tr("projects.card.rulesTitle")}</div>
        <textarea className="conv" placeholder={tr("projects.card.rulesPlaceholder")} value={conventions ?? project.conventions ?? ""} onChange={e => setConventions(e.target.value)} />
        <div className="row after">
          <button className="btn sm" onClick={async () => { const r = await act("/api/project/brief", { name: project.name, conventions: conventions ?? project.conventions ?? "" }); if (r) setConventions(null); }}>{tr("projects.card.saveRules")}</button>
          <span className="hint">{tr("projects.card.rulesHint")}</span>
        </div>
      </div>
      <GateSection project={project} />
      <div>
        <div className="sec">{tr("projects.finalApproval.title")}</div>
        <label className="chk">
          <input type="checkbox" checked={!!project.finalApproval} onChange={e => void act("/api/project/final-approval", { name: project.name, on: e.target.checked })} />{tr("projects.finalApproval.enable")}
        </label>
        <div className="hint after">{tr("projects.finalApproval.hint")}</div>
      </div>
      <FilesSection name={project.name} />
      <PlanSection project={project} briefDraft={brief} conventionsDraft={conventions} onDraftsSaved={() => { setBrief(null); setConventions(null); }} onOpenDoc={onOpenDoc} />
      {tasks.length ? <ProjectStats tasks={tasks} /> : null}
      <InterviewDialog
        project={project}
        open={interviewOpen}
        idea={brief ?? project.brief ?? ""}
        onIdeaChange={setBrief}
        onStarted={() => setBrief(null)}
        onClose={() => setInterviewOpen(false)}
        onApplied={() => { setBrief(null); setConventions(null); }}
      />
    </div>
  );
}
