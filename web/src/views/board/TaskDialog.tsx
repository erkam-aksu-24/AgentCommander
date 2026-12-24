import { useEffect, useState } from "react";
import { useApp } from "../../api/AppState";
import { useModels } from "../../api/useModels";
import { useConfirm } from "../../components/Confirm";
import { useToast } from "../../components/Toast";
import { LEVEL_NAMES, PRIORITY_LABELS, STATUSES, applyDraftBody, isTaskRunning, liveWorkerRun, priorityOf, taskCode, waitingDeps, type Priority, type TaskDraft } from "../../lib/board";
import { who } from "../../lib/derive";
import { hms, paletteIndex } from "../../lib/format";
import { fmtRunUsage } from "../../lib/usage";
import { RunLog } from "./RunLog";
import { t as tr } from "../../i18n";
import { TaskDeps } from "./TaskDeps";
import { TaskSkills } from "./TaskSkills";

// An unapplied level/model draft outlives the dialog (it unmounts on close); the old UI kept it until another task was opened.
let keptDraft: TaskDraft | null = null;

export function TaskDialog({ taskId, onClose, onWatch, onReview, onApprove }: { taskId: number; onClose: () => void; onWatch: (taskId: number) => void; onReview: (taskId: number) => void; onApprove: (taskId: number) => void }) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const models = useModels();
  const runId = s ? liveWorkerRun(s, taskId)?.id : undefined;
  const [draft, setDraft] = useState<TaskDraft | null>(() => {
    // Opening another task, or this task on a newer run, drops the kept draft.
    if (keptDraft && (keptDraft.id !== taskId || keptDraft.runId !== runId)) keptDraft = null;
    return keptDraft;
  });
  useEffect(() => { keptDraft = draft; }, [draft]);
  const [note, setNote] = useState("");
  // A draft belongs to one task.
  const [shownId, setShownId] = useState(taskId);
  if (shownId !== taskId) {
    setShownId(taskId);
    setDraft(null);
  }
  // A draft only means something while the run it was made for lives; applying it later would re-run finished work.
  const live = !!s && isTaskRunning(s, taskId);
  const stale = !live || (draft !== null && draft.runId !== runId);
  if (stale && draft !== null) setDraft(null);
  if (!s) return null;
  const t = s.tasks.find(x => x.id === taskId);
  if (!t) {
    return (
      <>
        <p>{tr("board.taskDialog.notFound")}</p>
        <button className="btn" onClick={onClose}>{tr("board.taskDialog.close")}</button>
      </>
    );
  }
  const dr = !stale && draft && draft.id === t.id ? draft : null;
  const runs = s.runs.filter(r => r.taskId === t.id && r.kind !== "plan").reverse();
  const total = fmtRunUsage(...runs.map(r => r.usage));
  const curModel = dr?.model !== undefined ? dr.model : t.model || "";
  const dirty = !!dr && (dr.level !== undefined || dr.model !== undefined);
  const stName = STATUSES.find(x => x.id === t.status)?.label ?? t.status;
  const save = (body: Record<string, unknown>, quiet = true) => act("/api/task/" + t.id, body, { quiet });

  // Running tasks keep level/model changes in a draft; others save at once.
  const setField = (field: "level" | "model", value: string) => {
    if (live) setDraft({ ...(dr ?? { id: t.id, runId }), [field]: value });
    else void save({ [field]: value });
  };
  const apply = async () => {
    if (!dr) return;
    const body = applyDraftBody(dr);
    setDraft(null);
    const r = await save(body);
    if (r) toast(s.settings.paused ? tr("board.taskDialog.savedPaused") : tr("board.taskDialog.savedApplying"));
  };
  const saveNote = async () => {
    if (!note.trim()) return;
    if (await save({ note }, false)) setNote("");
  };
  // Close first so the dialog never flashes "Görev bulunamadı." after the refresh.
  const remove = async () => {
    if (!await confirm({ title: tr("board.taskDialog.deleteTitle"), message: tr("board.taskDialog.deleteMessage", { code: taskCode(t.id) }) + (live ? tr("board.taskDialog.deleteRunning") : ""), confirmLabel: tr("board.taskDialog.delete"), danger: true })) return;
    onClose();
    if (await act("/api/task/delete", { id: t.id }, { quiet: true })) toast(tr("board.taskDialog.deleted"));
  };

  return (
    <>
      <h2>{taskCode(t.id) + " " + t.title}</h2>
      <div className="meta">
        {tr("board.taskDialog.statusLabel")} <b>{stName}</b> · {tr("board.taskDialog.assigneeLabel")} <b>{t.assignee || "—"}</b> · {tr("board.taskDialog.projectLabel")} <b>{t.project || "—"}</b> · {tr("board.taskDialog.teamLabel")} <b>{t.team || "—"}</b> · {tr("board.taskDialog.createdByLabel")} <b>{who(s, t.createdBy)}</b>
        {t.dependsOn && t.dependsOn.length > 0 && <> · {tr("board.taskDialog.dependsLabel")} <b>{"#" + t.dependsOn.join(", #")}</b>{waitingDeps(s, t).length ? tr("board.taskDialog.depsWaiting") : tr("board.taskDialog.depsReady")}</>}
      </div>
      {t.needsApproval && t.status !== "done" && (
        <div className="meta tdlg-live">
          {tr("board.taskDialog.needsApproval")}{" "}
          <button className="btn sm ok" onClick={() => void act("/api/task/" + t.id + "/approve", {}, { quiet: true })}>{tr("board.taskDialog.allowRun")}</button>
        </div>
      )}
      {t.description && <pre>{t.description}</pre>}
      <TaskSkills task={t} />
      <TaskDeps task={t} />
      {live && (
        <div className="meta tdlg-live">
          {dirty
            ? tr("board.taskDialog.liveDirty")
            : tr("board.taskDialog.liveRunning")}
        </div>
      )}
      {live && <button className="btn sm" onClick={() => { onClose(); onWatch(t.id); }}>{tr("board.taskDialog.watch")}</button>}
      {t.status === "review" && <button className="btn sm" onClick={() => onReview(t.id)}>{tr("board.taskDialog.openReview")}</button>}
      <h3>{tr("board.taskDialog.history")}</h3>
      {t.log.length
        ? t.log.map((l, i) => (
          <div key={i} className="msg">
            <div className="h"><div className={"who pal-" + paletteIndex(l.by)}><b>{who(s, l.by)}</b><span>{hms(l.at)}</span></div></div>
            <div className="b">{l.note}</div>
          </div>
        ))
        : <div className="empty">{tr("board.taskDialog.noLog")}</div>}
      {runs.length > 0 && <h3>{tr("board.taskDialog.runsTitle") + (total ? " · " + total : "")}</h3>}
      {runs.map(r => (
        <details key={r.id} open={r.status === "running"}>
          <summary>{tr("board.taskDialog.run", { id: r.id, agent: r.agent, model: r.model, status: r.status }) + (r.branch ? tr("board.taskDialog.runBranch", { branch: r.branch }) : "") + (r.usage ? " · " + fmtRunUsage(r.usage) : "")}</summary>
          <div className="meta">{tr("board.taskDialog.folder", { path: r.workdir })}</div>
          <RunLog text={r.output || tr("board.taskDialog.noOutput")} follow={r.status === "running"} />
        </details>
      ))}
      <div className="acts">
        <input className="inp tdlg-note" placeholder={tr("board.taskDialog.notePlaceholder")} value={note} onChange={e => setNote(e.target.value)} />
        <select className="sel tdlg-pri" value={priorityOf(t)} onChange={e => void save({ priority: e.target.value })}>
          {(Object.keys(PRIORITY_LABELS) as Priority[]).map(k => <option key={k} value={k}>{tr("board.taskDialog.priorityOption", { value: PRIORITY_LABELS[k] })}</option>)}
        </select>
        <select className="sel tdlg-lvl" value={dr?.level !== undefined ? dr.level : t.level ? String(t.level) : ""} onChange={e => setField("level", e.target.value)}>
          <option value="">{tr("board.taskDialog.levelAuto")}</option>
          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{tr("board.taskDialog.levelOption", { n, name: LEVEL_NAMES[n]! })}</option>)}
        </select>
        <select className="sel tdlg-mdl" value={curModel} onChange={e => setField("model", e.target.value)}>
          <option value="">{tr("board.taskDialog.modelAuto")}</option>
          {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          {curModel && !models.some(m => m.id === curModel) && <option value={curModel}>{curModel}</option>}
        </select>
        {dirty && <button className="btn pri" onClick={() => void apply()}>{tr("board.taskDialog.applyNow")}</button>}
        {dirty && <button className="btn" onClick={() => setDraft(null)}>{tr("board.taskDialog.cancel")}</button>}
        <select className="sel tdlg-team" value={t.team || ""} onChange={e => void save({ team: e.target.value })}>
          <option value="">{tr("board.taskDialog.teamNone")}</option>
          {Object.keys(s.teams).map(n => <option key={n} value={n}>{tr("board.taskDialog.teamOption", { name: n })}</option>)}
          {t.team && !Object.keys(s.teams).includes(t.team) && <option value={t.team}>{tr("board.taskDialog.teamOption", { name: t.team })}</option>}
        </select>
        <button className="btn" onClick={() => void saveNote()}>{tr("board.taskDialog.saveNote")}</button>
        <button className="btn ok" onClick={() => t.status === "review" ? onApprove(t.id) : void save({ status: "done", note: tr("board.approvedNote") })}>{tr("board.taskDialog.approveDone")}</button>
        <button className="btn" onClick={() => void save({ status: "todo", note: tr("board.reopenedNote") })}>{tr("board.taskDialog.reopen")}</button>
        <button className="btn bad" onClick={() => void remove()}>{tr("board.taskDialog.delete")}</button>
        <button className="btn" onClick={onClose}>{tr("board.taskDialog.close")}</button>
      </div>
    </>
  );
}
