import type { CSSProperties } from "react";
import type { Task } from "../../api/types";
import { barHeight, levelCounts, statusCounts } from "../../lib/projects";

// The only inline style: data-driven sizes go through the --v custom property.
const size = (v: number) => ({ "--v": v }) as CSSProperties;

export function ProjectStats({ tasks }: { tasks: Task[] }) {
  const counts = statusCounts(tasks);
  const levels = levelCounts(tasks);
  const max = Math.max(...levels) || 1;
  return (
    <div>
      <div className="sec">{"Görevler (" + tasks.length + ")"}</div>
      <div className="stack">
        {counts.map(c => <i key={c.id} className={"s-" + c.id} title={c.id + ": " + c.count} style={size(c.pct)} />)}
      </div>
      <div className="legend">
        {counts.map(c => <span key={c.id}><i className={"s-" + c.id} />{c.label + " " + c.count}</span>)}
      </div>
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
