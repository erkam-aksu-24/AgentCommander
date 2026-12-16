import { useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { useModels } from "../../api/useModels";
import { useConfirm } from "../../components/Confirm";
import { useToast } from "../../components/Toast";
import { LEVEL_NAMES, PRIORITY_LABELS, STATUSES, applyDraftBody, isTaskRunning, liveWorkerRun, priorityOf, taskCode, waitingDeps, type Priority, type TaskDraft } from "../../lib/board";
import { who } from "../../lib/derive";
import { hms, paletteIndex } from "../../lib/format";
import { TaskDeps } from "./TaskDeps";
import { TaskSkills } from "./TaskSkills";

// An unapplied level/model draft outlives the dialog (it unmounts on close); the old UI kept it until another task was opened.
let keptDraft: TaskDraft | null = null;

export function TaskDialog({ taskId, onClose, onWatch }: { taskId: number; onClose: () => void; onWatch: (taskId: number) => void }) {
  const { state: s, act } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const models = useModels();
  const runId = s ? liveWorkerRun(s, taskId)?.id : undefined;
  const [draft, setDraftState] = useState<TaskDraft | null>(() => {
    // Opening another task, or this task on a newer run, drops the kept draft.
    if (keptDraft && (keptDraft.id !== taskId || keptDraft.runId !== runId)) keptDraft = null;
    return keptDraft;
  });
  const setDraft = (d: TaskDraft | null) => { keptDraft = d; setDraftState(d); };
  const [note, setNote] = useState("");
  // A draft belongs to one task.
  const shownId = useRef(taskId);
  useEffect(() => {
    if (shownId.current === taskId) return;
    shownId.current = taskId;
    setDraft(null);
  }, [taskId]);
  // A draft only means something while the run it was made for lives; applying it later would re-run finished work.
  const live = !!s && isTaskRunning(s, taskId);
  const stale = !live || (draft !== null && draft.runId !== runId);
  useEffect(() => { if (stale) setDraft(null); }, [stale]);
  if (!s) return null;
  const t = s.tasks.find(x => x.id === taskId);
  if (!t) {
    return (
      <>
        <p>Görev bulunamadı.</p>
        <button className="btn" onClick={onClose}>Kapat</button>
      </>
    );
  }
  const dr = !stale && draft && draft.id === t.id ? draft : null;
  const runs = s.runs.filter(r => r.taskId === t.id && r.kind !== "plan").reverse();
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
    if (r) toast(s.settings.paused ? "Kaydedildi; duraklatılmış, Devam et ile başlar" : "Kaydedildi; yeni ayarla başlıyor");
  };
  const saveNote = async () => {
    if (!note.trim()) return;
    if (await save({ note }, false)) setNote("");
  };
  // Close first so the dialog never flashes "Görev bulunamadı." after the refresh.
  const remove = async () => {
    if (!await confirm({ title: "Görevi sil", message: taskCode(t.id) + " silinsin mi? Bu geri alınamaz." + (live ? " Çalışan ajan durdurulur." : ""), confirmLabel: "Sil", danger: true })) return;
    onClose();
    if (await act("/api/task/delete", { id: t.id }, { quiet: true })) toast("Görev silindi");
  };

  return (
    <>
      <h2>{taskCode(t.id) + " " + t.title}</h2>
      <div className="meta">
        Durum: <b>{stName}</b> · Atanan: <b>{t.assignee || "—"}</b> · Proje: <b>{t.project || "—"}</b> · Takım: <b>{t.team || "—"}</b> · Oluşturan: <b>{who(s, t.createdBy)}</b>
        {t.dependsOn && t.dependsOn.length > 0 && <> · Bağımlı: <b>{"#" + t.dependsOn.join(", #")}</b>{waitingDeps(s, t).length ? " (bekliyor)" : " (hazır)"}</>}
      </div>
      {t.needsApproval && t.status !== "done" && (
        <div className="meta tdlg-live">
          Bu görevi bir ajan Tam izin modunda oluşturdu ya da değiştirdi; siz onaylayana kadar otomatik çalışmaz. Açıklamayı okuyup onaylayın.{" "}
          <button className="btn sm ok" onClick={() => void act("/api/task/" + t.id + "/approve", {}, { quiet: true })}>Çalıştırmayı onayla</button>
        </div>
      )}
      {t.description && <pre>{t.description}</pre>}
      <TaskSkills task={t} />
      <TaskDeps task={t} />
      {live && (
        <div className="meta tdlg-live">
          {dirty
            ? "Değişiklik henüz uygulanmadı: \"Kaydet ve hemen uygula\" çalışan ajanı durdurur ve görevi yeni ayarla baştan başlatır."
            : "Bu görev şu an çalışıyor. Seviye veya modeli değiştirirseniz Kaydet ile hemen yeni ayarla yeniden başlar."}
        </div>
      )}
      {live && <button className="btn sm" onClick={() => { onClose(); onWatch(t.id); }}>Canlı izle</button>}
      <h3>Geçmiş</h3>
      {t.log.length
        ? t.log.map((l, i) => (
          <div key={i} className="msg">
            <div className="h"><div className={"who pal-" + paletteIndex(l.by)}><b>{who(s, l.by)}</b><span>{hms(l.at)}</span></div></div>
            <div className="b">{l.note}</div>
          </div>
        ))
        : <div className="empty">Kayıt yok.</div>}
      {runs.length > 0 && <h3>Ajan çalıştırmaları</h3>}
      {runs.map(r => (
        <details key={r.id} open={r.status === "running"}>
          <summary>{"Çalıştırma #" + r.id + " · " + r.agent + " · " + r.model + " · " + r.status + (r.branch ? " · dal " + r.branch : "")}</summary>
          <div className="meta">{"Klasör: " + r.workdir}</div>
          <pre>{r.output || "(henüz çıktı yok)"}</pre>
        </details>
      ))}
      <div className="acts">
        <input className="inp tdlg-note" placeholder="Not ekle…" value={note} onChange={e => setNote(e.target.value)} />
        <select className="sel tdlg-pri" value={priorityOf(t)} onChange={e => void save({ priority: e.target.value })}>
          {(Object.keys(PRIORITY_LABELS) as Priority[]).map(k => <option key={k} value={k}>{"Öncelik: " + PRIORITY_LABELS[k]}</option>)}
        </select>
        <select className="sel tdlg-lvl" value={dr?.level !== undefined ? dr.level : t.level ? String(t.level) : ""} onChange={e => setField("level", e.target.value)}>
          <option value="">Seviye: otomatik (3)</option>
          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{"Seviye " + n + " · " + LEVEL_NAMES[n]}</option>)}
        </select>
        <select className="sel tdlg-mdl" value={curModel} onChange={e => setField("model", e.target.value)}>
          <option value="">Model: seviyeye göre</option>
          {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          {curModel && !models.some(m => m.id === curModel) && <option value={curModel}>{curModel}</option>}
        </select>
        {dirty && <button className="btn pri" onClick={() => void apply()}>Kaydet ve hemen uygula</button>}
        {dirty && <button className="btn" onClick={() => setDraft(null)}>Vazgeç</button>}
        <select className="sel tdlg-team" value={t.team || ""} onChange={e => void save({ team: e.target.value })}>
          <option value="">Takım: —</option>
          {Object.keys(s.teams).map(n => <option key={n} value={n}>{"Takım: " + n}</option>)}
          {t.team && !Object.keys(s.teams).includes(t.team) && <option value={t.team}>{"Takım: " + t.team}</option>}
        </select>
        <button className="btn" onClick={() => void saveNote()}>Notu kaydet</button>
        <button className="btn ok" onClick={() => void save({ status: "done", note: "Onaylandı" })}>Onayla (bitti)</button>
        <button className="btn" onClick={() => void save({ status: "todo", note: "Yeniden açıldı" })}>Yeniden aç</button>
        <button className="btn bad" onClick={() => void remove()}>Sil</button>
        <button className="btn" onClick={onClose}>Kapat</button>
      </div>
    </>
  );
}
