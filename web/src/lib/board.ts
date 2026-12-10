import type { ApiState, Run, Task, TaskStatus } from "../api/types";
import { validProjectFilter } from "./derive";
import { waitingOn } from "./teams";

export type Priority = NonNullable<Task["priority"]>;

export const STATUSES: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "Yapılacak" },
  { id: "in_progress", label: "Devam" },
  { id: "review", label: "İnceleme" },
  { id: "blocked", label: "Engelli" },
  { id: "done", label: "Bitti" },
];

export const PRIORITY_LABELS: Record<Priority, string> = { critical: "Kritik", high: "Yüksek", medium: "Orta", low: "Düşük" };

export const LEVEL_NAMES: Record<number, string> = { 1: "Çok basit", 2: "Basit", 3: "Orta", 4: "Zor", 5: "Çok zor", 6: "En zor" };

export const taskCode = (id: number): string => "#TSK-" + String(id).padStart(3, "0");

export const priorityOf = (t: Task): Priority => t.priority || "medium";

/** Tasks of the chosen project; a filter naming a deleted project counts as "all". */
export function tasksFor(s: ApiState, projFilter: string): Task[] {
  const f = validProjectFilter(s, projFilter);
  return f ? s.tasks.filter(t => t.project === f) : s.tasks;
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
  if (!s.tasks.some(x => x.id === id)) return { kind: "error", message: "Görev bulunamadı. Listeden seçin." };
  if (id === t.id) return { kind: "error", message: "Bir görev kendine bağlı olamaz." };
  const cur = t.dependsOn || [];
  if (cur.includes(id)) return { kind: "none" };
  return { kind: "add", value: [...cur, id] };
}

export function addSkill(s: ApiState, t: Task, input: string): AddResult<string[]> {
  const name = input.trim();
  if (!name) return { kind: "none" };
  if (!Object.hasOwn(s.skills, name)) return { kind: "error", message: "Bilinmeyen beceri: " + name + ". Listeden seçin." };
  const cur = t.skills || [];
  if (cur.includes(name)) return { kind: "none" };
  if (cur.length >= 12) return { kind: "error", message: "Bir göreve en fazla 12 beceri atanır. Çok sayıda beceri için takım becerilerini kullanın." };
  return { kind: "add", value: [...cur, name] };
}

/** `runId` is the live worker run the draft was made for. */
export type TaskDraft = { id: number; runId?: number; level?: string; model?: string };

/** Body that restarts the task with the changed level/model fields only. */
export function applyDraftBody(d: TaskDraft): Record<string, string> {
  const body: Record<string, string> = { status: "todo", note: "Seviye/model değiştirildi; çalışma durduruldu, yeni ayarla yeniden başlatılıyor." };
  if (d.level !== undefined) body.level = d.level;
  if (d.model !== undefined) body.model = d.model;
  return body;
}

/** Engine and model the task runs on: its own "engine:model", else its level's slot; null without either. */
export function taskRoute(s: ApiState, t: Task): { engine: string; model: string } | null {
  const q = /^([a-z0-9-]+):(.+)$/.exec(t.model ?? "");
  if (q) return { engine: q[1]!, model: q[2]! };
  const slot = t.level ? s.settings.team[String(t.level)] : undefined;
  return slot ? { engine: slot.engine, model: slot.model } : null;
}

export type CardState = { cls: "wait" | "queue" | "run" | "review" | "blocked" | "done"; label: string };

/** Footer status of a board card: waiting tasks are "Bekliyor", other todo ones "Sırada". */
export function cardState(s: ApiState, t: Task): CardState {
  switch (t.status) {
    case "todo": return waitingDeps(s, t).length || teamWaitFor(s, t).length ? { cls: "wait", label: "Bekliyor" } : { cls: "queue", label: "Sırada" };
    case "in_progress": return isTaskRunning(s, t.id) ? { cls: "run", label: "Çalışıyor" } : { cls: "queue", label: "Devam ediyor" };
    case "review": return { cls: "review", label: "Onay bekliyor" };
    case "blocked": return { cls: "blocked", label: "Engelli" };
    default: return { cls: "done", label: "Bitti" };
  }
}

/** The card's "Öncelik: Yüksek · …" line, without the last note (shown apart). */
export function cardMeta(s: ApiState, t: Task, projFilter: string): string[] {
  const out = ["Öncelik: " + PRIORITY_LABELS[priorityOf(t)]];
  if (t.team) out.push("Takım: " + t.team);
  if (t.project && !validProjectFilter(s, projFilter)) out.push("Proje: " + t.project);
  if (t.status === "todo") {
    const wt = waitingDeps(s, t);
    if (wt.length) out.push("Bağımlılık: " + wt.map(taskCode).join(", ") + " bitince başlar");
    const tw = teamWaitFor(s, t);
    if (tw.length) out.push("Takım bekliyor: " + tw.join(", "));
  }
  if (t.skills && t.skills.length) out.push("Beceri: " + t.skills.length);
  return out;
}
