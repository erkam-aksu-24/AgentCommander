/** Git housekeeping: periodic worktree sweep (worktrees.ts), the user's clean-up of leftovers (cleanup.ts) and the clean-up after a manager run. */
import { addMessage } from "../chat.js";
import { expireFolders, removeLeftovers, type CleanupMode, type CleanupResult } from "../cleanup.js";
import { read, write } from "../db/tx.js";
import { abortCollabMerge, sweepWorktrees } from "../worktrees.js";
import { isRunning, state } from "./state.js";
import { t } from "../i18n/index.js";

export const SWEEP_EVERY_MS = 60_000;
/** The age limit counts in days, so looking once an hour is enough. */
const EXPIRE_EVERY_MS = 60 * 60_000;
let lastExpiry = 0;

/** Removes worktrees that are no longer needed and verifies the merge of done tasks (worktrees.ts). One sweep at a time. */
export async function sweep(project?: string) {
  if (state.sweeping) return;
  state.sweeping = true;
  try {
    await sweepWorktrees(isRunning, project);
    if (!project && Date.now() - lastExpiry >= EXPIRE_EVERY_MS) {
      const days = (await read(st => st.settings.get())).cleanupDays;
      if (days) { lastExpiry = Date.now(); await expireFolders(days, isRunning); }
    }
  } catch { /* best effort */ } finally { state.sweeping = false; state.lastSweep = Date.now(); }
}

/** The user's clean-up; waits for a running sweep so the two never work on the same folder. "busy" when that takes too long. */
export async function cleanUp(picks: { project: string; branch: string; head: string }[], mode: CleanupMode, waitMs = 20_000): Promise<CleanupResult | "busy"> {
  const until = Date.now() + waitMs;
  while (state.sweeping) {
    if (Date.now() > until) return "busy";
    await new Promise(r => setTimeout(r, 100));
  }
  state.sweeping = true;
  try { return await removeLeftovers(picks, mode, isRunning); } finally { state.sweeping = false; }
}

/**
 * After a review/chat/triage manager run: a merge of a collab/* branch it left unfinished (conflicts) in the project folder is aborted
 * (the prompt asks for that, this makes sure), then the project's worktrees are swept so a done task's merge is verified right away.
 */
export async function afterManagerGit(project?: string) {
  try {
    const p = project ? await read(st => st.projects.get(project)) : undefined;
    if (p?.git) {
      const branch = await abortCollabMerge(p.path).catch(() => null);
      if (branch) await write("dispatcher", "system", st => {
        const now = new Date().toISOString();
        const owner = st.runs.list({ kind: "worker", project: p.name }).find(r => r.branch === branch);
        const note = t("dispatch.mergeAborted", { branch });
        if (owner && st.tasks.get(owner.taskId)) st.tasks.addLog(owner.taskId, { by: "dispatcher", at: now, note });
        addMessage(st, { from: "dispatcher", to: "all", project: p.name, text: note });
      }).catch(() => undefined);
    }
  } catch { /* best effort */ }
  await sweep(project);
}
