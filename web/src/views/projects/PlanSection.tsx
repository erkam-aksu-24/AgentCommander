import { useState } from "react";
import { useApp } from "../../api/AppState";
import type { Project } from "../../api/types";
import { useToast } from "../../components/Toast";
import { latestPlanRun, planButton, planSaveBody } from "../../lib/projects";

export function PlanSection({ project, briefDraft, conventionsDraft, onDraftsSaved, onOpenDoc }: {
  project: Project;
  briefDraft: string | null;
  conventionsDraft: string | null;
  onDraftsSaved: () => void;
  onOpenDoc: (name: string, which: "roadmap" | "report") => void;
}) {
  const { state, act } = useApp();
  const toast = useToast();
  const managerBusy = !!state?.managerBusy;
  const btn = planButton(project, managerBusy);
  const planning = project.planStatus === "planning";
  const run = state ? latestPlanRun(state, project.name) : undefined;
  // The details element is open while planning; it follows `planning` only when that flips,
  // so a manual toggle by the user survives the 1.5s state refreshes.
  const [open, setOpen] = useState(planning);
  const [shownPlanning, setShownPlanning] = useState(planning);
  if (shownPlanning !== planning) {
    setShownPlanning(planning);
    setOpen(planning);
  }

  // Blocks double clicks until the save+plan requests finish (planStatus flips only on a later refresh).
  const [busy, setBusy] = useState(false);

  async function plan() {
    setBusy(true);
    try {
      const body = planSaveBody(project.name, briefDraft, conventionsDraft);
      if (body) {
        const saved = await act("/api/project/brief", body, { quiet: true });
        if (!saved) return; // keep the user's drafts and do not start a run on a stale brief
        onDraftsSaved();
      }
      const r = await act("/api/project/plan", { name: project.name }, { quiet: true });
      if (r) toast("Üst ajan planlamaya başladı");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="sec">3 · Plan</div>
      <div className="row">
        <button className="btn pri" disabled={btn.disabled || busy} onClick={() => void plan()}>
          {btn.spinning ? <span className="spin" /> : null}{btn.label}
        </button>
        <button className="btn" onClick={() => onOpenDoc(project.name, "roadmap")}>Yol haritasını aç</button>
        <button className="btn" onClick={() => onOpenDoc(project.name, "report")}>Rapor</button>
        {managerBusy && !planning ? <span className="hint">Üst ajan başka bir işte…</span> : null}
      </div>
      {project.planNote ? <div className="hint pre">{project.planNote}</div> : null}
      {run ? (
        <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
          <summary>Üst ajan çıktısı ({run.status})</summary>
          <pre>{run.output || "(henüz çıktı yok)"}</pre>
        </details>
      ) : null}
    </div>
  );
}
