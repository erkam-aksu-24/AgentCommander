/**
 * Startup recovery: runs recorded as "running" by a previous process are dead now. They are marked failed and their tasks / plans /
 * interviews freed; engines the previous process left behind are ended (pid-reuse guarded) and stale worktree entries pruned.
 */
import { write } from "../db/tx.js";
import { migrateLegacySkills } from "../skills.js";
import { killStaleRun } from "../proctree.js";
import { pruneWorktrees } from "../worktrees.js";
import { state } from "./state.js";

export function recoverAfterRestart(): void {
  void migrateLegacySkills("dispatcher").catch(() => undefined);
  void write("dispatcher", "system", st => {
    const stale: { pid: number; engine: string }[] = [];
    // Manager messages written before Message.kind existed answered the chat: mark them so old questions do not look unanswered.
    const settings = st.settings.get();
    if (!settings.chatKindMigrated) {
      for (const m of st.messages.query({ from: "manager" })) if (!m.kind) st.messages.update(m.id, { kind: "chat" });
      settings.chatKindMigrated = true;
      st.settings.set(settings);
    }
    for (const r of st.runs.list({ status: "running" })) {
      if (r.pid) stale.push({ pid: r.pid, engine: r.engine ?? r.model.split(":")[0] ?? "" });
      const now = new Date().toISOString();
      st.runs.update(r.id, { status: "error", endedAt: now, output: r.output + "\n[panel yeniden başlatıldı]" });
      if (r.kind === "worker") {
        const t = st.tasks.get(r.taskId);
        if (t && t.status === "in_progress") {
          st.tasks.update(t.id, { status: "todo", assignee: null });
          st.tasks.addLog(t.id, { by: "dispatcher", at: now, note: "Panel yeniden başlatıldığı için görev geri alındı." });
        }
      }
      if (r.kind === "plan" && r.project) {
        const p = st.projects.get(r.project);
        if (p?.planStatus === "planning") {
          p.planStatus = "error";
          p.planNote = "Panel yeniden başlatıldı; planı tekrar başlatın.";
          st.projects.put(r.project, p);
        }
      }
    }
    for (const [name, p] of Object.entries(st.projects.all())) {
      const iv = p.interview;
      if (iv?.status === "thinking") {
        iv.status = "error"; iv.error = "Panel yeniden başlatıldı; Tekrar dene."; delete iv.runId; iv.updatedAt = new Date().toISOString();
        st.projects.put(name, p);
      }
    }
    return { stale, repos: Object.values(st.projects.all()).filter(p => p.git).map(p => p.path) };
  }).then(async ({ stale, repos }) => {
    // engines run detached (own process group): one left by the previous process may still be alive. Best effort, pid-reuse guarded.
    for (const s of stale) await killStaleRun(s.pid, s.engine).catch(() => false);
    for (const repo of repos) await pruneWorktrees(repo).catch(() => undefined);
    state.lastSweep = 0;
  }).catch(() => undefined);
}
