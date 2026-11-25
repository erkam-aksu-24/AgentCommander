import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { PLAN_BADGE, projectTasks } from "../../lib/projects";
import { FilesSection } from "./FilesSection";
import { PlanSection } from "./PlanSection";
import { ProjectStats } from "./ProjectStats";

export function ProjectCard({ project, onShowOnBoard, onOpenDoc }: {
  project: Project;
  onShowOnBoard: (name: string) => void;
  onOpenDoc: (name: string, which: "roadmap" | "report") => void;
}) {
  const { state, act } = useApp();
  // null = no edit yet: the textarea shows the server value.
  const [brief, setBrief] = useState<string | null>(null);
  const [conventions, setConventions] = useState<string | null>(null);
  const pb = PLAN_BADGE[project.planStatus || "idle"];
  const tasks = state ? projectTasks(state, project.name) : [];
  return (
    <div className="proj">
      <div className="ph">
        <div>
          <h3>{project.name}<span className={"bd " + (project.git ? "ok" : "")}>{project.git ? "git" : "git değil"}</span><span className={"bd " + pb.cls}>{pb.label}</span></h3>
          <div className="path">{project.path}</div>
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => onShowOnBoard(project.name)}>Panoda göster</button>
          <button className="btn sm bad" onClick={() => { if (confirm(project.name + " listeden kaldırılsın mı? (klasör silinmez)")) void act("/api/project/delete", { name: project.name }, { quiet: true }); }}>Kaldır</button>
        </div>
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
    </div>
  );
}
