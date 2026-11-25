import { useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { useToast } from "../../components/Toast";
import type { TaskStatus } from "../../api/types";
import { STATUSES, dropTarget, liveWorkerRun, tasksFor } from "../../lib/board";
import { Dialog } from "../../components/Dialog";
import { QuickTaskForm } from "./QuickTaskForm";
import { TaskCard } from "./TaskCard";
import { TaskDialog } from "./TaskDialog";

export function BoardView({ projFilter }: { projFilter: string }) {
  const { state, act } = useApp();
  const toast = useToast();
  // The dragged id lives in a ref so a state refresh mid-drag cannot clear it.
  const dragId = useRef<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const [openTaskId, setOpenTaskId] = useState<number | null>(null);
  // A card that remounts mid-drag fires dragend on a detached node React never sees,
  // so window listeners make sure the drag state is always cleared.
  useEffect(() => {
    const reset = () => { dragId.current = null; setDragging(null); setOverCol(null); };
    window.addEventListener("dragend", reset);
    window.addEventListener("drop", reset);
    return () => {
      window.removeEventListener("dragend", reset);
      window.removeEventListener("drop", reset);
    };
  }, []);
  if (!state) return null;
  const watchRun = (taskId: number): void => {
    const run = liveWorkerRun(state, taskId);
    if (!run) { toast("Bu görev şu an çalışmıyor"); return; }
    try { localStorage.setItem("watchSrc", "run:" + run.id); } catch { /* storage unavailable */ }
    location.hash = "live";
  };
  const tasks = tasksFor(state, projFilter);
  return (
    <div className="scroll">
      <section className="view on">
        <QuickTaskForm projFilter={projFilter} />
        <div className="board">
          {STATUSES.map(s => {
            const list = tasks.filter(t => t.status === s.id);
            return (
              <div
                key={s.id}
                className={"col st-" + s.id + (overCol === s.id ? " over" : "")}
                data-status={s.id}
                onDragOver={e => { if (dragId.current == null) return; e.preventDefault(); setOverCol(s.id); }}
                onDragLeave={() => setOverCol(c => (c === s.id ? null : c))}
                onDrop={e => {
                  e.preventDefault();
                  setOverCol(null);
                  const t = dropTarget(dragId.current, state.tasks, s.id);
                  dragId.current = null;
                  setDragging(null);
                  if (t) void act("/api/task/" + t.id, { status: s.id, note: "Panoda taşındı: " + s.label }, { quiet: true });
                }}
              >
                <div className="colh"><div className="l"><i />{s.label}</div><span className="c">{list.length}</span></div>
                <div className="cards">
                  {list.length
                    ? list.map(t => <TaskCard
                      key={t.id}
                      task={t}
                      dragging={dragging === t.id}
                      onOpen={setOpenTaskId}
                      onWatch={watchRun}
                      onDragStart={() => { dragId.current = t.id; setDragging(t.id); }}
                      onDragEnd={() => { dragId.current = null; setDragging(null); setOverCol(null); }}
                    />)
                    : s.id === "todo" ? <div className="drop">Henüz görev yok. Hızlı görev ekleyin ya da Projeler sekmesinden bir proje planlatın.</div> : null}
                </div>
                {s.id === "blocked" ? <div className="drop"><img src="/assets/dropzone.svg" alt="" width="12" height="15.75" />Yeni kilitli görev buraya düşer</div> : null}
              </div>
            );
          })}
        </div>
      </section>
      <Dialog open={openTaskId !== null} onClose={() => setOpenTaskId(null)}>
        {openTaskId !== null && <TaskDialog taskId={openTaskId} onClose={() => setOpenTaskId(null)} onWatch={watchRun} />}
      </Dialog>
    </div>
  );
}
