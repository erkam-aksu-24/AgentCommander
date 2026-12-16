import { useState } from "react";
import { useConfirm } from "../../components/Confirm";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { interviewStatusText } from "../../lib/interview";
import { PLAN_BADGE, projectTasks } from "../../lib/projects";
import { FilesSection } from "./FilesSection";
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
          <h3>{project.name}<span className={"bd " + (project.git ? "ok" : "")}>{project.git ? "git" : "git değil"}</span><span className={"bd " + pb.cls}>{pb.label}</span></h3>
          <div className="path">{project.path}</div>
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => onShowOnBoard(project.name)}>Panoda göster</button>
          <button className="btn sm bad" onClick={async () => { if (await confirm({ title: "Projeyi kaldır", message: project.name + " listeden kaldırılsın mı? (klasör silinmez)", confirmLabel: "Kaldır", danger: true })) void act("/api/project/delete", { name: project.name }, { quiet: true }); }}>Kaldır</button>
        </div>
      </div>
      <div className="row">
        <button type="button" className="btn sm" onClick={openInterview}>
          {project.interview ? "Konuşmaya dön" : "Konuşarak tanımla"}
        </button>
        {project.interview && <span className="empty">{interviewStatusText(project.interview)}</span>}
      </div>
      <div>
        <div className="sec">1 · Ne istiyorsunuz?</div>
        <textarea placeholder="Ne istediğinizi yazın: hedef, kullanıcılar, kısıtlar, teknoloji, teslim beklentisi…" value={brief ?? project.brief ?? ""} onChange={e => setBrief(e.target.value)} />
        <div className="row after">
          <button className="btn sm" onClick={async () => { const r = await act("/api/project/brief", { name: project.name, brief: brief ?? project.brief ?? "" }); if (r) setBrief(null); }}>Brief'i kaydet</button>
          <span className="hint">İsteğe bağlı; gereksinim dosyaları varsa onlar esastır.</span>
        </div>
      </div>
      <div>
        <div className="sec">Kurallar ve standartlar (tüm ajanlara uygulanır)</div>
        <textarea className="conv" placeholder="Örn: Dosya, sınıf ve değişken adları İngilizce olsun (Reservation.Core gibi). Test çerçevesi xUnit. Kısa, anlaşılır commit mesajları." value={conventions ?? project.conventions ?? ""} onChange={e => setConventions(e.target.value)} />
        <div className="row after">
          <button className="btn sm" onClick={async () => { const r = await act("/api/project/brief", { name: project.name, conventions: conventions ?? project.conventions ?? "" }); if (r) setConventions(null); }}>Kuralları kaydet</button>
          <span className="hint">Bağlayıcıdır: görev metniyle çelişirse kural geçer; üst ajan incelemede de buna bakar.</span>
        </div>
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
