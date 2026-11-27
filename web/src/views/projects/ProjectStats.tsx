import type { Task } from "../../api/types";
import { StatusBar, size } from "../../components/StatusBar";
import { barHeight, levelCounts } from "../../lib/projects";

export function ProjectStats({ tasks }: { tasks: Task[] }) {
  const levels = levelCounts(tasks);
  const max = Math.max(...levels) || 1;
  return (
    <div>
      <div className="sec">{"Görevler (" + tasks.length + ")"}</div>
      <StatusBar tasks={tasks} />
      <div className="sec after">Zorluk dağılımı</div>
      <div className="hist">
        {levels.map((c, i) => (
          <div key={i} className={"h-" + (i + 1) + (c ? "" : " zero")} title={"Seviye " + (i + 1) + ": " + c + " görev"}>
            {c || ""}
            <i style={size(barHeight(c, max))} />
            {"S" + (i + 1)}
          </div>
        ))}
      </div>
    </div>
  );
}
