import { agentProfile, levelSlot } from "../../../src/profiles";
import type { ApiState, Run, Task, TaskStatus } from "../api/types";
import { validProjectFilter, visibleTasks } from "./derive";
import { waitingOn } from "./teams";
import { t as tr } from "../i18n";

export type Priority = NonNullable<Task["priority"]>;

export const STATUSES: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: tr("board.status.todo") },
  { id: "in_progress", label: tr("board.status.inProgress") },
  { id: "review", label: tr("board.status.review") },
  { id: "blocked", label: tr("board.status.blocked") },
  { id: "done", label: tr("board.status.done") },
];

export const PRIORITY_LABELS: Record<Priority, string> = { critical: tr("board.priority.critical"), high: tr("board.priority.high"), medium: tr("board.priority.medium"), low: tr("board.priority.low") };

export const LEVEL_NAMES: Record<number, string> = {
  1: tr("board.level.n1"), 2: tr("board.level.n2"), 3: tr("board.level.n3"), 4: tr("board.level.n4"), 5: tr("board.level.n5"), 6: tr("board.level.n6"),
};

export const taskCode = (id: number): string => "#TSK-" + String(id).padStart(3, "0");

export const priorityOf = (t: Task): Priority => t.priority || "medium";

/** Tasks of the chosen project; a filter naming a deleted or archived project counts as "all". */
export function tasksFor(s: ApiState, projFilter: string): Task[] {
  const f = validProjectFilter(s, projFilter);
  return f ? s.tasks.filter(t => t.project === f) : visibleTasks(s);
}

/** Class of a board column. "empty" lets a narrow board shrink it to a strip; "todo" never shrinks, as it shows the "no tasks" hint. */
export function colClass(status: TaskStatus, count: number, over: boolean): string {
  return "col st-" + status + (count === 0 && status !== "todo" ? " empty" : "") + (over ? " over" : "");
}

/** Dependencies that exist but are not done yet. */
export function waitingDeps(s: ApiState, t: Task): number[] {
  return (t.dependsOn || []).filter(id => s.tasks.some(x => x.id === id && x.status !== "done"));
}

/** Teams this task's team must wait for (startAfter teams with unfinished tasks). */
export function teamWaitFor(s: ApiState, t: Task): string[] {
  const tm = t.team ? s.teams[t.team] : undefined;
  return tm ? waitingOn(s, tm) : [];
}

const liveRun = (s: ApiState, r: Run): boolean => r.status === "running" && s.running.includes(r.id);

export const isTaskRunning = (s: ApiState, taskId: number): boolean => s.runs.some(r => r.taskId === taskId && liveRun(s, r));

export const liveWorkerRun = (s: ApiState, taskId: number): Run | undefined =>
  s.runs.find(r => r.taskId === taskId && r.kind === "worker" && liveRun(s, r));

/** Last log entry as a one-line preview plus its full text. */
export function lastNote(t: Task): { line: string; full: string } | null {
  const e = t.log && t.log[t.log.length - 1];
  if (!e) return null;
  return { line: e.by + ": " + String(e.note).split("\n")[0], full: e.note };
}

/** The dragged task if dropping it on `status` would change its column. */
export function dropTarget(draggedId: number | null, tasks: Task[], status: TaskStatus): Task | null {
  if (draggedId == null) return null;
  const t = tasks.find(x => x.id === draggedId);
  return t && t.status !== status ? t : null;
}

export type AddResult<T> = { kind: "add"; value: T } | { kind: "none" } | { kind: "error"; message: string };

export function addDep(s: ApiState, t: Task, input: string): AddResult<number[]> {
  const m = /\d+/.exec(input);
  const id = m ? Number(m[0]) : NaN;
  if (!s.tasks.some(x => x.id === id)) return { kind: "error", message: tr("board.errors.depNotFound") };
  if (id === t.id) return { kind: "error", message: tr("board.errors.depSelf") };
  const cur = t.dependsOn || [];
  if (cur.includes(id)) return { kind: "none" };
  return { kind: "add", value: [...cur, id] };
}

export function addSkill(s: ApiState, t: Task, input: string): AddResult<string[]> {
  const name = input.trim();
  if (!name) return { kind: "none" };
  if (!Object.hasOwn(s.skills, name)) return { kind: "error", message: tr("board.errors.unknownSkill", { name }) };
  const cur = t.skills || [];
  if (cur.includes(name)) return { kind: "none" };
  if (cur.length >= 12) return { kind: "error", message: tr("board.errors.skillLimit") };
  return { kind: "add", value: [...cur, name] };
}

/** `runId` is the live worker run the draft was made for. */
export type TaskDraft = { id: number; runId?: number; level?: string; model?: string };

/** Body that restarts the task with the changed level/model fields only. */
export function applyDraftBody(d: TaskDraft): Record<string, string> {
  const body: Record<string, string> = { status: "todo", note: tr("board.levelChangedNote") };
  if (d.level !== undefined) body.level = d.level;
  if (d.model !== undefined) body.model = d.model;
  return body;
}

/** Engine and model the task runs on: its own "engine:model", else its team's or level's profile, else its level's model; null without any. */
export function taskRoute(s: ApiState, t: Task): { engine: string; model: string } | null {
  const q = /^([a-z0-9-]+):(.+)$/.exec(t.model ?? "");
  if (q) return { engine: q[1]!, model: q[2]! };
  const team = t.team !== undefined && Object.hasOwn(s.teams, t.team) ? s.teams[t.team] : undefined;
  const slot = agentProfile(s.settings, team?.profile) ?? (t.level ? levelSlot(s.settings, t.level) : undefined);
  return slot ? { engine: slot.engine, model: slot.model } : null;
}

/** Automatic checks of the task's newest worker run, for its card. A "running" result counts only while the run is alive. */
export function taskGate(s: ApiState, t: Task): { cls: "run" | "ok" | "bad" | "warn"; label: string } | null {
  const run = s.runs.filter(r => r.taskId === t.id && r.kind === "worker").reduce<Run | undefined>((a, r) => (!a || r.id > a.id ? r : a), undefined);
  const g = run?.gate;
  if (!run || !g) return null;
  const command = g.command ?? "";
  switch (g.status) {
    case "running": return liveRun(s, run) ? { cls: "run", label: tr("board.gate.running", { command }) } : null;
    case "passed": return { cls: "ok", label: tr("board.gate.passed") };
    case "failed": return { cls: "bad", label: tr("board.gate.failed", { command }) };
    default: return { cls: "warn", label: tr("board.gate.error") };
  }
}

export type CardState = { cls: "wait" | "queue" | "run" | "review" | "blocked" | "done"; label: string };

/** Footer status of a board card: waiting tasks are "Bekliyor", other todo ones "Sırada". */
export function cardState(s: ApiState, t: Task): CardState {
  switch (t.status) {
    case "todo": return waitingDeps(s, t).length || teamWaitFor(s, t).length ? { cls: "wait", label: tr("board.cardState.waiting") } : { cls: "queue", label: tr("board.cardState.queued") };
    case "in_progress": return isTaskRunning(s, t.id) ? { cls: "run", label: tr("board.cardState.running") } : { cls: "queue", label: tr("board.cardState.inProgress") };
    case "review": return { cls: "review", label: tr("board.cardState.awaitingApproval") };
    case "blocked": return { cls: "blocked", label: tr("board.cardState.blocked") };
    default: return { cls: "done", label: tr("board.cardState.done") };
  }
}

/** The card's "Öncelik: Yüksek · …" line, without the last note (shown apart). */
export function cardMeta(s: ApiState, t: Task, projFilter: string): string[] {
  const out = [tr("board.cardMeta.priority", { value: PRIORITY_LABELS[priorityOf(t)] })];
  if (t.team) out.push(tr("board.cardMeta.team", { name: t.team }));
  if (t.project && !validProjectFilter(s, projFilter)) out.push(tr("board.cardMeta.project", { name: t.project }));
  if (t.status === "todo") {
    if (t.project && !Object.hasOwn(s.projects, t.project)) out.push(tr("board.cardMeta.projectRemoved"));
    const wt = waitingDeps(s, t);
    if (wt.length) out.push(tr("board.cardMeta.dependency", { codes: wt.map(taskCode).join(", ") }));
    const tw = teamWaitFor(s, t);
    if (tw.length) out.push(tr("board.cardMeta.teamWaiting", { names: tw.join(", ") }));
  }
  if (t.skills && t.skills.length) out.push(tr("board.cardMeta.skills", { count: t.skills.length }));
  return out;
}
