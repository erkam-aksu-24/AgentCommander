/**
 * The dispatcher's in-process mutable state, kept in one place: live run handles, the single manager slot, the manager backoff,
 * per-task/per-message retry counters of the automatic manager runs, the "hold new work" switch and the worktree sweep clock.
 */
import type { ChildProcess } from "node:child_process";
import type { Run } from "../store.js";
import { killTree } from "../proctree.js";

export interface Handle {
  child: ChildProcess;
  kind: NonNullable<Run["kind"]>;
  taskId: number;
  stopped: boolean;
  /** The user changed the task's status while this run was alive: stop it and leave the task alone. */
  orphan?: boolean;
  /** Killed by the run timeout (not by the user). */
  timedOut?: boolean;
}

export const handles = new Map<number, Handle>(); // by run id
export const reviewAttempts = new Map<number, number>(); // task id → automatic reviews that left it in `review`
export const chatAttempts = new Map<number, number>(); // newest pending message id → tries

/** Scalar state. */
export const state = {
  managerBackoffUntil: 0,
  managerStarting: 0,
  /** Set while no panel is open: running jobs finish, but nothing new is started. */
  holdNewWork: false,
  sweeping: false,
  lastSweep: 0,
  lastMemory: 0
};

export function resetManagerBackoffForTest() { state.managerBackoffUntil = 0; }
/** After a failed manager run: automatic manager runs (review/chat/triage) wait 3 minutes. */
export function startManagerBackoff() { state.managerBackoffUntil = Date.now() + 3 * 60_000; }
export const managerBackingOff = () => Date.now() < state.managerBackoffUntil;

export const isRunning = (runId: number) => handles.has(runId);
export const managerActive = () => state.managerStarting > 0 || [...handles.values()].some(h => h.kind !== "worker" && h.kind !== "memory");
export const activeRunCount = () => handles.size;
export const activeWorkerCount = () => [...handles.values()].filter(h => h.kind === "worker").length;
export function setHoldNewWork(hold: boolean) { state.holdNewWork = hold; }

/**
 * Takes the single manager slot synchronously (before any await), so two starters (HTTP plan, interview, review/chat/triage ticks)
 * cannot both pass the managerActive() check. Returns an idempotent release, or null when the manager is busy. runManager releases
 * the slot once the process is registered in `handles` (which keeps managerActive() true) or when the start fails.
 * `force` is only for a run chained from a finishing manager run (its handle still counts as active).
 */
export function takeManagerSlot(force = false): (() => void) | null {
  if (!force && managerActive()) return null;
  state.managerStarting++;
  let held = true;
  return () => { if (held) { held = false; state.managerStarting--; } };
}

/**
 * Runs a manager starter while holding the manager slot. `fn` calls `handOff()` when it passes the slot on to a run (runManager
 * releases it from then on); on every other path (early return, throw) the slot is released here.
 */
export async function withManagerSlot<T>(busy: () => T, fn: (handOff: () => () => void) => Promise<T>): Promise<T> {
  const release = takeManagerSlot();
  if (!release) return busy();
  let handed = false;
  try { return await fn(() => { handed = true; return release; }); }
  finally { if (!handed) release(); }
}

/** Stops every live worker run of a task without touching the task afterwards (the user moved the task elsewhere, e.g. reopened it). */
export function abandonTaskRuns(taskId: number): number {
  let n = 0;
  for (const h of handles.values()) if (h.kind === "worker" && h.taskId === taskId) { h.stopped = true; h.orphan = true; killTree(h.child); n++; }
  return n;
}

export function stopRun(runId: number, sync = false): boolean {
  const h = handles.get(runId);
  if (!h) return false;
  h.stopped = true;
  killTree(h.child, { sync });
  return true;
}

/** Stops every live run. `sync` is for process exit (signal handlers), where an async taskkill would never run. */
export function stopAll(sync = false) { for (const id of [...handles.keys()]) stopRun(id, sync); }
