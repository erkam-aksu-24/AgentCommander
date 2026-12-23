import { useEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { postJson } from "../../api/client";
import { useToast } from "../../components/Toast";
import type { TaskStatus } from "../../api/types";
import { STATUSES, colClass, dropTarget, liveWorkerRun, tasksFor } from "../../lib/board";
import { Loading } from "../../components/Loading";
import { Dialog } from "../../components/Dialog";
import { t as tr } from "../../i18n";
import { QuickTaskForm } from "./QuickTaskForm";
import { TaskCard } from "./TaskCard";
import { ReviewDialog } from "./ReviewDialog";
import { TaskDialog } from "./TaskDialog";

export function BoardView({ projFilter }: { projFilter: string }) {
  const { state, act, refresh } = useApp();
  const toast = useToast();
  // The dragged id lives in a ref so a state refresh mid-drag cannot clear it.
  const dragId = useRef<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const [openTaskId, setOpenTaskId] = useState<number | null>(null);
  const [review, setReview] = useState<{ id: number; notice?: string } | null>(null);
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
  if (!state) return <Loading />;
  const watchRun = (taskId: number): void => {
    const run = liveWorkerRun(state, taskId);
    if (!run) { toast(tr("board.notRunningToast")); return; }
    try { localStorage.setItem("watchSrc", "run:" + run.id); } catch { /* storage unavailable */ }
    location.hash = "live";
  };
  // Approving merges the task's branch. When that is not possible the review window opens and says why.
  const approve = async (id: number) => {
    const r = await postJson<{ merged?: boolean }>(`/api/task/${id}/review/approve`, {});
    if (r.ok) toast(r.data.merged ? tr("board.review.mergedToast") : tr("board.review.approvedToast"));
    else { setOpenTaskId(null); setReview({ id, notice: r.error }); }
    await refresh();
  };
  const openReview = (id: number) => { setOpenTaskId(null); setReview({ id }); };
  const tasks = tasksFor(state, projFilter);
  return (
    <div className="scroll">
      <section className="view on">
        <QuickTaskForm projFilter={projFilter} />
        <div className="boardwrap">
          <div className="board">
            {STATUSES.map(s => {
              const list = tasks.filter(t => t.status === s.id);
              return (
                <div
                  key={s.id}
                  className={colClass(s.id, list.length, overCol === s.id)}
                  data-status={s.id}
                  onDragOver={e => { if (dragId.current == null) return; e.preventDefault(); setOverCol(s.id); }}
                  onDragLeave={e => {
                    // Also fires when moving onto a child of the column; clearing then would make a strip flicker open and shut.
                    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                    setOverCol(c => (c === s.id ? null : c));
                  }}
                  onDrop={e => {
                    e.preventDefault();
                    setOverCol(null);
                    const t = dropTarget(dragId.current, state.tasks, s.id);
                    dragId.current = null;
                    setDragging(null);
                    if (t && t.status === "review" && s.id === "done") void approve(t.id);
                  else if (t) void act("/api/task/" + t.id, { status: s.id, note: tr("board.movedNote", { status: s.label }) }, { quiet: true });
                  }}
                >
                  <div className="colh"><span className="l">{s.label}</span><span className="c">{list.length}</span></div>
                  <div className="cards">
                    {list.length
                      ? list.map(t => <TaskCard
                        key={t.id}
                        task={t}
                        projFilter={projFilter}
                        dragging={dragging === t.id}
                        onOpen={setOpenTaskId}
                        onWatch={watchRun}
                      onReview={openReview}
                      onApprove={id => void approve(id)}
                        onDragStart={() => { dragId.current = t.id; setDragging(t.id); }}
                        onDragEnd={() => { dragId.current = null; setDragging(null); setOverCol(null); }}
                      />)
                      : s.id === "todo" ? <div className="drop">{tr("board.emptyTodo")}</div> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      <Dialog open={openTaskId !== null} onClose={() => setOpenTaskId(null)}>
        {openTaskId !== null && <TaskDialog taskId={openTaskId} onClose={() => setOpenTaskId(null)} onWatch={watchRun} onReview={openReview} onApprove={id => void approve(id)} />}
      </Dialog>
      <Dialog open={review !== null} onClose={() => setReview(null)} className="review">
        {review !== null && <ReviewDialog key={review.id} taskId={review.id} notice={review.notice} onClose={() => setReview(null)} onDetails={() => { setReview(null); setOpenTaskId(review.id); }} />}
      </Dialog>
    </div>
  );
}
