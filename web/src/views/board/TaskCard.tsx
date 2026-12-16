import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { useApp } from "../../api/AppState";
import { usePrompt } from "../../components/Confirm";
import { useEngines } from "../../api/useEngines";
import type { Task } from "../../api/types";
import { LEVEL_NAMES, cardMeta, cardState, lastNote, taskCode, taskRoute } from "../../lib/board";
import { engineLabel } from "../../lib/models";

type Props = {
  task: Task;
  projFilter: string;
  dragging: boolean;
  onOpen: (id: number) => void;
  onWatch: (id: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
};

export function TaskCard({ task: t, projFilter, dragging, onOpen, onWatch, onDragStart, onDragEnd }: Props) {
  const { state, act } = useApp();
  const { engines } = useEngines();
  const prompt = usePrompt();
  if (!state) return null;
  const st = t.status;
  const open = () => onOpen(t.id);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  };
  const onDrag = (e: DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(t.id));
    onDragStart();
  };
  const stop = (fn: () => void) => (e: MouseEvent) => { e.stopPropagation(); fn(); };
  const approve = () => void act("/api/task/" + t.id, { status: "done", note: "Onaylandı" }, { quiet: true });
  const allowRun = () => void act("/api/task/" + t.id + "/approve", {}, { quiet: true });
  const sendBack = async () => {
    const n = await prompt({ title: "Geri gönder", label: "Düzeltme notu", confirmLabel: "Geri gönder", placeholder: "Ne düzeltilmeli?" });
    if (n) void act("/api/task/" + t.id, { status: "todo", note: "Revize: " + n }, { quiet: true });
  };

  const cs = cardState(state, t);
  const note = lastNote(t);
  const route = taskRoute(state, t);
  const routeText = route ? engineLabel(engines, route.engine) + " · " + route.model : "Seviye: otomatik";
  const meta = cardMeta(state, t, projFilter);
  const action = cs.cls === "run"
    ? <button type="button" className="lnk" onClick={stop(() => onWatch(t.id))}>Canlı izle</button>
    : <button type="button" className="lnk" onClick={stop(open)}>{st === "review" ? "İncele" : "Ayrıntı aç"}</button>;

  return (
    <div
      className={"card st-" + st + (dragging ? " dragging" : "")}
      role="button" tabIndex={0} draggable onClick={open} onKeyDown={onKey} onDragStart={onDrag} onDragEnd={onDragEnd}
    >
      <div className="r1">
        <span className="id">{taskCode(t.id)}</span>
        {t.level ? <span className="lvc" title={"Seviye " + t.level}>{t.level + " " + LEVEL_NAMES[t.level]}</span> : null}
      </div>
      <h4>{t.title}</h4>
      {st === "done"
        ? <p className="meta">{"Tamamlandı: " + new Date(t.updatedAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</p>
        : <p className="meta">{meta.join(" · ")}{note && st !== "blocked" ? <span title={note.full}>{" · Son not: " + note.line}</span> : null}</p>}
      {st === "blocked" && note ? <p className="bnote" title={note.full}>{"Engel: " + note.full}</p> : null}
      <p className="route" title={t.assignee ? "Atanan: " + t.assignee : undefined}>{routeText}</p>
      {cs.cls === "run" ? <div className="prog"><b /></div> : null}
      <div className="foot">
        <span className={"cst " + cs.cls}><i />{cs.label}</span>
        {action}
      </div>
      {t.needsApproval && st !== "done" ? (
        <div className="acts" title="Bir ajan bu görevi Tam izin modunda oluşturdu; siz onaylayana kadar çalışmaz.">
          <span className="meta">Onay bekliyor</span>
          <button type="button" className="btn sm ok" onClick={stop(allowRun)}>Çalıştırmayı onayla</button>
        </div>
      ) : null}
      {st === "review" ? (
        <div className="acts">
          <button type="button" className="btn sm ok" onClick={stop(approve)}><img src="/assets/check.svg" alt="" width="9.5" height="7" />Onayla</button>
          <button type="button" className="btn sm" onClick={stop(sendBack)}><img src="/assets/undo.svg" alt="" width="9.3" height="8.75" />Geri gönder</button>
        </div>
      ) : null}
    </div>
  );
}
