import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { useApp } from "../../api/AppState";
import type { Task } from "../../api/types";
import { LEVEL_NAMES, PRIORITY_LABELS, isTaskRunning, lastNote, priorityOf, taskCode, teamWaitFor, waitingDeps } from "../../lib/board";
import { who } from "../../lib/derive";
import { paletteIndex } from "../../lib/format";

type Props = {
  task: Task;
  dragging: boolean;
  onOpen: (id: number) => void;
  onWatch: (id: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
};

export function TaskCard({ task: t, dragging, onOpen, onWatch, onDragStart, onDragEnd }: Props) {
  const { state, act } = useApp();
  if (!state) return null;
  const st = t.status;
  const done = st === "done";
  const open = () => onOpen(t.id);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  };

  const foot = (
    <div className="foot">
      {t.assignee ? (
        <div className="a">
          {done ? null : <div className={"av16 pal-" + paletteIndex(t.assignee)}>{t.assignee.charAt(0).toUpperCase()}</div>}
          <span>{t.assignee}</span>
        </div>
      ) : (
        <div className="a"><div className="av16 none">?</div><span className="none">Atanmamış</span></div>
      )}
      <div className="o">{who(state, t.createdBy)}</div>
    </div>
  );

  const onDrag = (e: DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(t.id));
    onDragStart();
  };
  const cls = "card" + (done ? " done" : "") + (st === "blocked" ? " blocked" : "") + (dragging ? " dragging" : "");
  const common = { className: cls, role: "button", tabIndex: 0, draggable: true, onClick: open, onKeyDown: onKey, onDragStart: onDrag, onDragEnd };
  const approve = (e: MouseEvent) => { e.stopPropagation(); void act("/api/task/" + t.id, { status: "done", note: "Onaylandı" }, { quiet: true }); };
  const sendBack = (e: MouseEvent) => {
    e.stopPropagation();
    const n = prompt("Düzeltme notu?");
    if (n) void act("/api/task/" + t.id, { status: "todo", note: "Revize: " + n }, { quiet: true });
  };
  if (done) {
    return (
      <div {...common}>
        <div className="r1"><span className="id">{taskCode(t.id)}</span><span className="dchip">Bitti</span></div>
        <h4>{t.title}</h4>
        {foot}
      </div>
    );
  }

  const note = lastNote(t);
  const wt = waitingDeps(state, t);
  const tw = teamWaitFor(state, t);
  const prio = priorityOf(t);
  const running = st === "in_progress" && isTaskRunning(state, t.id);
  const hasTags = !!(t.project || t.level || t.team || wt.length || (t.skills && t.skills.length));
  return (
    <div {...common}>
      <div className="r1"><span className="id">{taskCode(t.id)}</span><span className={"pr " + prio}>{PRIORITY_LABELS[prio]}</span></div>
      <h4>{t.title}</h4>
      {hasTags ? (
        <div className="tags">
          {t.team ? <span className="tag" title="Takım">{t.team}</span> : null}
          {tw.length && st === "todo" ? <span className="tag wait" title="Bu takımın başlaması için şu takımların işi bitmeli">{"takım bekliyor: " + tw.join(", ")}</span> : null}
          {t.project ? <span className="tag">{t.project}</span> : null}
          {t.level ? <span className={"lv lv-" + t.level} title={LEVEL_NAMES[t.level]}>{"Sv " + t.level}</span> : null}
          {t.skills && t.skills.length ? <span className="tag" title={t.skills.join(", ")}>{"beceri " + t.skills.length}</span> : null}
          {wt.length && st === "todo" ? <span className="tag wait" title="Bağımlı görevler bitince başlar">{"bekliyor: #" + wt.join(", #")}</span> : null}
        </div>
      ) : null}
      {running ? <div className="prog"><b /></div> : null}
      {running ? <button type="button" className="btn sm cardwatch" onClick={e => { e.stopPropagation(); onWatch(t.id); }}>Canlı izle</button> : null}
      {note ? (st === "blocked" ? <div className="bnote">{"Son not: " + note.full}</div> : <div className="note" title={note.full}>{"Son not: " + note.line}</div>) : null}
      {foot}
      {st === "review" ? (
        <div className="acts">
          <button type="button" className="btn ok" onClick={approve}><img src="/assets/check.svg" alt="" width="9.5" height="7" />Onayla</button>
          <button type="button" className="btn" onClick={sendBack}><img src="/assets/undo.svg" alt="" width="9.3" height="8.75" />Geri gönder</button>
        </div>
      ) : null}
    </div>
  );
}
