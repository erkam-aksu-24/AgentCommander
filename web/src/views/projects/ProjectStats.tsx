import type { Task } from "../../api/types";
import { StatusBar, size } from "../../components/StatusBar";
import { barHeight, levelCounts } from "../../lib/projects";
import { t as tr } from "../../i18n";

export function ProjectStats({ tasks }: { tasks: Task[] }) {
  const levels = levelCounts(tasks);
  const max = Math.max(...levels) || 1;
  return (
    <div>
      <div className="sec">{tr("projects.stats.tasks", { count: tasks.length })}</div>
      <StatusBar tasks={tasks} />
      <div className="sec after">{tr("projects.stats.difficulty")}</div>
      <div className="hist">
        {levels.map((c, i) => (
          <div key={i} className={"h-" + (i + 1) + (c ? "" : " zero")} title={tr("projects.stats.levelTitle", { level: i + 1, count: c })}>
            {c || ""}
            <i style={size(barHeight(c, max))} />
            {tr("projects.stats.levelShort", { level: i + 1 })}
          </div>
        ))}
      </div>
    </div>
  );
}
