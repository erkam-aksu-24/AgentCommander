/** Git housekeeping: periodic worktree sweep (worktrees.ts) and the clean-up after a manager run. */
import { addMessage } from "../chat.js";
import { read, write } from "../db/tx.js";
import { abortCollabMerge, sweepWorktrees } from "../worktrees.js";
import { isRunning, state } from "./state.js";

export const SWEEP_EVERY_MS = 60_000;

/** Removes worktrees that are no longer needed and verifies the merge of done tasks (worktrees.ts). One sweep at a time. */
export async function sweep(project?: string) {
  if (state.sweeping) return;
  state.sweeping = true;
  try { await sweepWorktrees(isRunning, project); } catch { /* best effort */ } finally { state.sweeping = false; state.lastSweep = Date.now(); }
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
        const note = `Üst ajanın yarım kalan birleştirmesi geri alındı (git merge --abort): ${branch}. Çakışma çözülmeden görev bitti sayılmamalı.`;
        if (owner && st.tasks.get(owner.taskId)) st.tasks.addLog(owner.taskId, { by: "dispatcher", at: now, note });
        addMessage(st, { from: "dispatcher", to: "all", project: p.name, text: note });
      }).catch(() => undefined);
    }
  } catch { /* best effort */ }
  await sweep(project);
}
