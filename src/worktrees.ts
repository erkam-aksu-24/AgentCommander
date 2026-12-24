/**
 * Lifecycle of the per-run git worktrees (COLLAB_DIR/worktrees/<label>-t<task>-r<run>, branch collab/…) the dispatcher creates.
 *  - sweepWorktrees: once a run's worktree is no longer needed it is removed; its branch is deleted only when merged (`git branch -d`).
 *      done task, latest run  → merge verified in code: branch merged into the project's HEAD and nothing uncommitted left behind;
 *                               otherwise the task gets a note + a chat message and the worktree stays.
 *      superseded run / deleted task → uncommitted changes are first committed onto the run's own branch (nothing is lost), then the
 *                               worktree is removed; an unmerged branch is kept.
 *      anything else (review, in progress, todo, blocked) → kept: the manager still reviews/triages it and a retry may follow.
 *      what is kept for a blocked, deleted or unmerged task is the user's to remove (cleanup.ts).
 *  - abortCollabMerge: a merge of a collab/* branch the manager left unfinished (conflicts) in the project folder is aborted.
 *  - pruneWorktrees: `git worktree prune` (stale administrative entries) at startup.
 * Only folders under COLLAB_DIR/worktrees are ever removed; the project's own working tree is never removed.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type Project, type Run, type Task } from "./store.js";
import { addMessage } from "./chat.js";
import { read, write } from "./db/tx.js";
import { t } from "./i18n/index.js";

/** Runs git without a shell; resolves with exit code and output, never rejects. */
export function gitRun(cwd: string, args: string[], timeout = 60_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise(resolve =>
    execFile("git", args, { cwd, windowsHide: true, timeout }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : -1) : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    }));
}

export const worktreesRoot = () => path.join(COLLAB_DIR, "worktrees");

const norm = (p: string) => {
  const r = path.resolve(p);
  return process.platform === "win32" ? r.toLowerCase() : r;
};

/** True only for a folder strictly inside COLLAB_DIR/worktrees. */
export function isManagedWorktree(dir: string): boolean {
  const root = norm(worktreesRoot());
  const d = norm(dir);
  return d !== root && d.startsWith(root + path.sep);
}

export async function pruneWorktrees(repo: string): Promise<void> {
  await gitRun(repo, ["worktree", "prune"]);
}

/** null = could not tell (not a repo, unknown branch…). */
export async function isMerged(repo: string, branch: string): Promise<boolean | null> {
  const r = await gitRun(repo, ["merge-base", "--is-ancestor", branch, "HEAD"]);
  return r.code === 0 ? true : r.code === 1 ? false : null;
}

/** Uncommitted (tracked or untracked, not ignored) changes in a worktree; null when git cannot tell. */
export async function isDirty(dir: string): Promise<boolean | null> {
  const r = await gitRun(dir, ["status", "--porcelain"]);
  return r.code === 0 ? r.stdout.trim().length > 0 : null;
}

/** Commits everything left in the worktree onto its own branch, so removing the folder loses nothing. */
export async function snapshot(dir: string, label: string): Promise<boolean> {
  if ((await gitRun(dir, ["add", "-A"])).code !== 0) return false;
  const c = await gitRun(dir, ["-c", "user.name=AgentCommander", "-c", "user.email=agentcommander@localhost", "commit", "--no-verify", "-q", "-m", t("worktrees.snapshotCommit", { label })]);
  return c.code === 0;
}

/**
 * After a successful worker run: commits everything the worker left uncommitted in its worktree onto the task branch, so the merge
 * check (merged + nothing uncommitted) sees the work. Workers are not asked to commit. The repository's own identity is used; a
 * neutral one only for the fields that are not configured. Returns the new commit (short sha), null when there was nothing to
 * commit, or an error text.
 */
export async function commitWorkerChanges(dir: string, message: string): Promise<{ sha: string } | { error: string } | null> {
  const dirty = await isDirty(dir);
  if (dirty === null) return { error: t("worktrees.statusFailed") };
  if (!dirty) return null;
  const add = await gitRun(dir, ["add", "-A"]);
  if (add.code !== 0) return { error: (add.stderr || t("worktrees.addFailed")).trim().slice(0, 300) };
  const ident: string[] = [];
  if ((await gitRun(dir, ["config", "user.name"])).code !== 0) ident.push("-c", "user.name=AgentCommander");
  if ((await gitRun(dir, ["config", "user.email"])).code !== 0) ident.push("-c", "user.email=agentcommander@localhost");
  const c = await gitRun(dir, [...ident, "commit", "--no-verify", "-q", "-m", message]);
  if (c.code !== 0) return { error: (c.stderr || c.stdout || t("worktrees.commitFailed")).trim().slice(0, 300) };
  const sha = await gitRun(dir, ["rev-parse", "--short", "HEAD"]);
  return { sha: sha.stdout.trim() };
}

/** True when the folder is a worktree the dispatcher made and it has nothing uncommitted. */
export async function isCleanWorktree(dir: string): Promise<boolean> {
  return isManagedWorktree(dir) && (await isDirty(dir)) === false;
}

/**
 * Drops what the automatic checks left behind (reports, a touched lockfile), so the merge check does not take it for lost work.
 * Only for a worktree that was clean before the checks; ignored files (node_modules, dist) stay.
 */
export async function resetWorktree(dir: string): Promise<void> {
  if (!isManagedWorktree(dir)) return;
  await gitRun(dir, ["reset", "--hard", "-q"]);
  await gitRun(dir, ["clean", "-fdq"]);
}

export async function removeWorktree(repo: string, dir: string): Promise<boolean> {
  if (!isManagedWorktree(dir) || norm(dir) === norm(repo)) return false;
  const r = await gitRun(repo, ["worktree", "remove", "--force", dir]);
  if (r.code !== 0) return false;
  await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  return true;
}

/** `git branch -d` refuses an unmerged branch: only merged work is ever deleted. */
async function deleteMergedBranch(repo: string, branch: string): Promise<boolean> {
  if (!branch.startsWith("collab/")) return false;
  return (await gitRun(repo, ["branch", "-d", branch])).code === 0;
}

/** The collab/* branch of an unfinished merge (MERGE_HEAD) in `repo`, or null when no such merge is in progress. */
export async function collabMergeInProgress(repo: string): Promise<string | null> {
  const head = await gitRun(repo, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
  if (head.code !== 0) return null;
  const sha = head.stdout.trim();
  const refs = await gitRun(repo, ["for-each-ref", "--points-at", sha, "--format=%(refname:short)", "refs/heads/collab/"]);
  return refs.stdout.split(/\r?\n/).map(s => s.trim()).find(Boolean) ?? null;
}

/** Aborts a merge of a collab/* branch left unfinished in `repo`; returns the branch when it did. A user's own merge is never touched. */
export async function abortCollabMerge(repo: string): Promise<string | null> {
  const branch = await collabMergeInProgress(repo);
  if (!branch) return null;
  return (await gitRun(repo, ["merge", "--abort"])).code === 0 ? branch : null;
}

export type WorktreeAction = "keep" | "verify" | "retire";

/**
 * What to do with a finished run's worktree. `latestRunId` = newest worker run of the task (undefined when the task is gone).
 * verify = the task is done and this run produced its result; retire = superseded by a newer run, or the task was deleted.
 */
export function worktreeAction(run: Pick<Run, "id">, task: Pick<Task, "status"> | undefined, latestRunId: number | undefined): WorktreeAction {
  if (!task) return "retire";
  if (latestRunId !== undefined && run.id < latestRunId) return "retire";
  return task.status === "done" ? "verify" : "keep";
}

/** Merge-check note prefix; matched against existing (persisted) notes, so a note written in another language is not seen. */
const mark = () => t("worktrees.mergeCheck.mark");

/**
 * Cleans up worktrees of finished runs and verifies merges of done tasks (see the file comment). `isLive(runId)` = the run's process
 * is still alive. `project` limits the sweep to one project. Best effort: git failures leave things as they are.
 */
export async function sweepWorktrees(isLive: (runId: number) => boolean, project?: string): Promise<void> {
  let names: string[];
  try { names = await fs.readdir(worktreesRoot()); } catch { return; }
  if (!names.length) return;
  const snap = await read(st => {
    const runs = st.runs.list({ kind: "worker" });
    const latest = new Map<number, number>();
    for (const r of runs) if (r.id > (latest.get(r.taskId) ?? 0)) latest.set(r.taskId, r.id);
    const withTree = runs.filter(r => r.branch && r.workdir && isManagedWorktree(r.workdir));
    const tasks = new Map<number, Task | undefined>(withTree.map(r => [r.taskId, st.tasks.get(r.taskId)]));
    return { withTree, latest, tasks, projects: st.projects.all() as Record<string, Project> };
  });
  const byDir = new Map(snap.withTree.map(r => [norm(r.workdir), r]));
  for (const name of names) {
    const run = byDir.get(norm(path.join(worktreesRoot(), name)));
    if (!run || !run.branch || run.status === "running" || isLive(run.id)) continue;
    if (project && run.project !== project) continue;
    const proj = run.project ? snap.projects[run.project] : undefined;
    if (!proj?.git || norm(proj.path) === norm(run.workdir)) continue;
    try { if (!(await fs.stat(proj.path)).isDirectory()) continue; } catch { continue; }
    const task = snap.tasks.get(run.taskId);
    const action = worktreeAction(run, task, task ? snap.latest.get(run.taskId) : undefined);
    if (action === "keep") continue;
    const dirty = await isDirty(run.workdir);
    if (dirty === null) continue;
    if (action === "retire") {
      if (dirty && !(await snapshot(run.workdir, `#${run.id}`))) continue;
      if (await removeWorktree(proj.path, run.workdir)) await deleteMergedBranch(proj.path, run.branch);
      continue;
    }
    // verify: the task is done with this run's work
    const merged = await isMerged(proj.path, run.branch);
    if (merged === null) continue;
    if (merged && !dirty) {
      if (await removeWorktree(proj.path, run.workdir)) await deleteMergedBranch(proj.path, run.branch);
      continue;
    }
    const why = dirty
      ? t("worktrees.mergeCheck.dirty", { workdir: run.workdir })
      : t("worktrees.mergeCheck.notMerged", { branch: run.branch });
    await write("dispatcher", "system", st => {
      const tk = st.tasks.get(run.taskId);
      if (!tk || tk.status !== "done" || tk.log.some(e => e.note.startsWith(mark()) && e.note.includes(run.branch!))) return;
      const now = new Date().toISOString();
      const note = t("worktrees.mergeCheck.note", { mark: mark(), why, branch: run.branch! });
      st.tasks.addLog(tk.id, { by: "dispatcher", at: now, note });
      addMessage(st, { from: "dispatcher", to: "all", text: `#${tk.id} "${tk.title}": ${note}`, ...(tk.project ? { project: tk.project } : {}) });
    }).catch(() => undefined);
  }
}
