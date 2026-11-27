import type { CSSProperties } from "react";
import type { Task } from "../api/types";
import { statusCounts } from "../lib/projects";

// The only inline style: data-driven sizes go through the --v custom property.
export const size = (v: number) => ({ "--v": v }) as CSSProperties;

export function StatusBar({ tasks }: { tasks: Task[] }) {
  const counts = statusCounts(tasks);
  return (
    <>
      <div className="stack">
        {counts.map(c => <i key={c.id} className={"s-" + c.id} title={c.id + ": " + c.count} style={size(c.pct)} />)}
      </div>
      <div className="legend">
        {counts.map(c => <span key={c.id}><i className={"s-" + c.id} />{c.label + " " + c.count}</span>)}
      </div>
    </>
  );
}
