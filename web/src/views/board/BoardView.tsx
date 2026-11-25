import { useState } from "react";
import { useApp } from "../../api/AppState";
import { STATUSES, tasksFor } from "../../lib/board";
import { QuickTaskForm } from "./QuickTaskForm";
import { TaskCard } from "./TaskCard";

export function BoardView({ projFilter }: { projFilter: string }) {
  const { state } = useApp();
  // Read by the task dialog added in a later task.
  const [, setOpenTaskId] = useState<number | null>(null);
  if (!state) return null;
  const tasks = tasksFor(state, projFilter);
  return (
    <div className="scroll">
      <section className="view on">
        <QuickTaskForm projFilter={projFilter} />
        <div className="board">
          {STATUSES.map(s => {
            const list = tasks.filter(t => t.status === s.id);
            return (
              <div key={s.id} className={"col st-" + s.id} data-status={s.id}>
                <div className="colh"><div className="l"><i />{s.label}</div><span className="c">{list.length}</span></div>
                <div className="cards">
                  {list.length
                    ? list.map(t => <TaskCard key={t.id} task={t} onOpen={setOpenTaskId} />)
                    : s.id === "todo" ? <div className="drop">Henüz görev yok. Hızlı görev ekleyin ya da Projeler sekmesinden bir proje planlatın.</div> : null}
                </div>
                {s.id === "blocked" ? <div className="drop"><img src="/assets/dropzone.svg" alt="" width="12" height="15.75" />Yeni kilitli görev buraya düşer</div> : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
