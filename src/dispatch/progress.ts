/**
 * What a live worker run is doing right now, for its board card: phase, when it last printed something and how many files it changed.
 * Kept in memory only: it means nothing once the run has ended or the panel was restarted.
 */
import { listChanges, resolveSource } from "../changes.js";
import { read } from "../db/tx.js";

export interface RunProgress {
  phase: "prepare" | "run" | "check";
  /** Epoch ms of the last output, or of the phase's start while it has printed nothing. */
  activeAt: number;
  files?: { count: number; add: number; del: number; /** more files than were counted */ more?: boolean };
}

/** Files are counted again after this long, and only while someone asks (the panel is open). */
export const COUNT_EVERY_MS = 10_000;

interface Entry extends RunProgress { countedAt: number; counting: boolean }
const entries = new Map<number, Entry>(); // by run id

export function startProgress(runId: number, now = Date.now()): void {
  entries.set(runId, { phase: "prepare", activeAt: now, countedAt: 0, counting: false });
}

/** Does nothing once the run has ended. */
export function setPhase(runId: number, phase: RunProgress["phase"], now = Date.now()): void {
  const e = entries.get(runId);
  if (e) { e.phase = phase; e.activeAt = now; }
}

export function touchOutput(runId: number, now = Date.now()): void {
  const e = entries.get(runId);
  if (e) e.activeAt = now;
}

export function endProgress(runId: number): void { entries.delete(runId); }

async function countFiles(runId: number, e: Entry): Promise<void> {
  e.counting = true;
  try {
    const s = await read(st => { const run = st.runs.get(runId); return { runs: run ? [run] : [], projects: st.projects.all() }; });
    const src = await resolveSource(s, `run:${runId}`);
    if ("error" in src || !src.git) return;
    const { files, truncated, note } = await listChanges(src);
    if (note) return; // git failed: keep the last good count
    e.files = {
      count: files.length, add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0), ...(truncated ? { more: true } : {})
    };
  } catch { /* the folder went away or git is busy: try again later */ } finally {
    e.counting = false;
    e.countedAt = Date.now();
  }
}

/** Progress of every live worker run by run id. `count`: also refresh old file counts in the background, for a later call to show. */
export function runProgress(count: boolean, now = Date.now()): Record<string, RunProgress> {
  const out: Record<string, RunProgress> = {};
  for (const [id, e] of entries) {
    if (count && e.phase !== "prepare" && !e.counting && now - e.countedAt >= COUNT_EVERY_MS) void countFiles(id, e);
    out[id] = { phase: e.phase, activeAt: e.activeAt, ...(e.files ? { files: e.files } : {}) };
  }
  return out;
}
