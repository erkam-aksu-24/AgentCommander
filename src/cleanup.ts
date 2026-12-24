/**
 * What finished work leaves behind and nobody will continue by itself: `collab/*` branches and their worktree folders of blocked,
 * deleted and done-but-unmerged tasks, and of attempts that a newer one replaced. sweepWorktrees (worktrees.ts) keeps all of these
 * on purpose; here the user removes them, and an age limit (Settings.cleanupDays, off unless set) may remove the folders.
 *  - removing a folder loses nothing git tracks: uncommitted changes are committed onto the branch first. Ignored files go.
 *  - removing a branch throws its work away. Only the user does that; the last commit is written down so it can be brought back.
 *  - a task that is open (todo, in progress, review) is never listed: its next attempt or its review still needs the work.
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { addMessage } from "./chat.js";
import { read, write } from "./db/tx.js";
import { t } from "./i18n/index.js";
import type { Project, Run, Task } from "./store.js";
import { collabMergeInProgress, gitRun, isDirty, isManagedWorktree, pruneWorktrees, removeWorktree, snapshot } from "./worktrees.js";

export type LeftoverReason = "blocked" | "deleted" | "replaced" | "unmerged" | "unknown";
export interface Leftover {
  project: string;
  branch: string;
  /** Tip of the branch; a removal is refused when it moved since the list was made. */
  head: string;
  reason: LeftoverReason;
  /** Last time the work was touched: the run's end, the task's last change or the last commit. */
  at: string;
  /** Commits that are not in the project's current branch. */
  commits: number;
  /** The worktree folder, while it exists. */
  folder?: string;
  /** The folder holds changes that are not on the branch yet. */
  dirty?: boolean;
  taskId?: number;
  title?: string;
}

export const CLEANUP_DAYS_MAX = 365;
/** Most branches one request may remove. */
export const CLEANUP_MAX_ITEMS = 200;

type RunInfo = Pick<Run, "id" | "taskId" | "branch" | "status" | "startedAt" | "endedAt">;
export interface TaskRuns { task?: Pick<Task, "status" | "updatedAt">; runs: RunInfo[] }

/** Why a run's branch is a leftover, or null while something may still need it. `x.runs` = all worker runs of the task. */
export function leftoverReason(run: Pick<Run, "id">, x: TaskRuns, isLive: (runId: number) => boolean): LeftoverReason | null {
  if (x.runs.some(r => r.status === "running" || isLive(r.id))) return null;
  if (!x.task) return "deleted";
  if (x.task.status !== "blocked" && x.task.status !== "done") return null;
  if (x.runs.some(r => r.id > run.id)) return "replaced";
  return x.task.status === "blocked" ? "blocked" : "unmerged";
}

const lines = (s: string) => s.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
const later = (...xs: (string | undefined)[]) => xs.filter((x): x is string => !!x).reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));

/** Checked-out branches of the repository and their folders. */
async function checkouts(repo: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let dir = "";
  for (const l of lines((await gitRun(repo, ["worktree", "list", "--porcelain"])).stdout)) {
    if (l.startsWith("worktree ")) dir = l.slice(9);
    else if (l.startsWith("branch refs/heads/")) out.set(l.slice(18), path.resolve(dir));
  }
  return out;
}

/** Every leftover of the git projects (or of one), newest first. Projects that share a repository list it once. */
export async function listLeftovers(isLive: (runId: number) => boolean, only?: string): Promise<Leftover[]> {
  const s = await read(st => {
    const byTask = new Map<number, RunInfo[]>();
    const byBranch = new Map<string, RunInfo>();
    for (const r of st.runs.list({ kind: "worker" })) {
      const x: RunInfo = { id: r.id, taskId: r.taskId, branch: r.branch, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt };
      byTask.set(r.taskId, [...(byTask.get(r.taskId) ?? []), x]);
      if (r.branch) byBranch.set(r.branch, x);
    }
    const tasks = new Map([...byTask.keys()].map(id => {
      const k = st.tasks.get(id);
      return [id, k && { status: k.status, updatedAt: k.updatedAt, title: k.title }] as const;
    }));
    return { byTask, byBranch, tasks, projects: Object.values(st.projects.all() as Record<string, Project>) };
  });
  const out: Leftover[] = [];
  const seen = new Set<string>();
  for (const p of s.projects) {
    if (!p.git || (only && p.name !== only) || !existsSync(p.path)) continue;
    const common = await gitRun(p.path, ["rev-parse", "--git-common-dir"]);
    if (common.code !== 0) continue;
    const id = path.resolve(p.path, common.stdout.trim());
    if (seen.has(id)) continue;
    seen.add(id);
    const refs = lines((await gitRun(p.path, ["for-each-ref", "--format=%(refname:short) %(objectname) %(committerdate:iso-strict)", "refs/heads/collab/"])).stdout);
    if (!refs.length) continue;
    const [open, merging] = await Promise.all([checkouts(p.path), collabMergeInProgress(p.path)]);
    for (const ref of refs) {
      const [branch, head, committed] = ref.split(" ") as [string, string, string];
      const dir = open.get(branch);
      if (branch === merging || (dir && !isManagedWorktree(dir))) continue; // in use by the user or by another data folder
      const run = s.byBranch.get(branch);
      const task = run && s.tasks.get(run.taskId);
      const reason = run ? leftoverReason(run, { task, runs: s.byTask.get(run.taskId)! }, isLive) : "unknown";
      if (!reason) continue;
      const folder = dir && existsSync(dir) ? dir : undefined;
      const count = await gitRun(p.path, ["rev-list", "--count", `HEAD..${head}`]);
      out.push({
        project: p.name, branch, head, reason,
        at: later(committed, run?.endedAt ?? run?.startedAt, reason === "replaced" ? undefined : task?.updatedAt),
        commits: Number(count.stdout.trim()) || 0,
        ...(folder ? { folder, dirty: (await isDirty(folder)) !== false } : {}),
        ...(run ? { taskId: run.taskId } : {}), ...(task ? { title: task.title } : {})
      });
    }
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export type CleanupMode = "folder" | "branch";

/** Removes one leftover; returns an error text when it was left alone. `it` must come from a list made just now. */
async function removeOne(repo: string, it: Leftover, mode: CleanupMode): Promise<string | null> {
  let head = it.head;
  if (it.folder) {
    // also before the branch goes: the noted commit then holds everything that can be brought back
    if (it.dirty && !(await snapshot(it.folder, it.branch))) return t("cleanup.snapshotFailed", { branch: it.branch });
    if (!(await removeWorktree(repo, it.folder))) return t("cleanup.folderFailed", { folder: it.folder });
    head = (await gitRun(repo, ["rev-parse", "--verify", "-q", `refs/heads/${it.branch}`])).stdout.trim() || head;
  } else if (mode === "folder") return null;
  if (mode === "branch") {
    await pruneWorktrees(repo); // a folder deleted by hand still counts as checked out
    const r = await gitRun(repo, ["branch", "-D", it.branch]);
    if (r.code !== 0) return (r.stderr || t("cleanup.branchFailed", { branch: it.branch })).trim().slice(0, 300);
  }
  if (it.taskId !== undefined) {
    const note = t(mode === "branch" ? "cleanup.branchNote" : "cleanup.folderNote", { branch: it.branch, sha: head.slice(0, 12) });
    await write("dispatcher", "system", st => { if (st.tasks.get(it.taskId!)) st.tasks.addLog(it.taskId!, { by: "dispatcher", at: new Date().toISOString(), note }); });
  }
  return null;
}

export interface CleanupResult { removed: number; failed: { branch: string; error: string }[] }

/** Removes what the user picked. Each one is looked up again first: a task reopened or a branch that moved meanwhile is left alone. */
export async function removeLeftovers(picks: { project: string; branch: string; head: string }[], mode: CleanupMode, isLive: (runId: number) => boolean): Promise<CleanupResult> {
  const res: CleanupResult = { removed: 0, failed: [] };
  const projects = await read(st => st.projects.all() as Record<string, Project>);
  for (const name of new Set(picks.map(p => p.project))) {
    const now = new Map((projects[name] ? await listLeftovers(isLive, name) : []).map(l => [l.branch, l]));
    for (const p of picks.filter(x => x.project === name)) {
      const it = now.get(p.branch);
      const error = !it || it.head !== p.head ? t("cleanup.changed", { branch: p.branch }) : await removeOne(projects[name]!.path, it, mode);
      if (error) res.failed.push({ branch: p.branch, error }); else res.removed++;
    }
  }
  return res;
}

/** The age limit: removes the folders (never the branches) of leftovers nobody touched for `days` days. Returns how many. */
export async function expireFolders(days: number, isLive: (runId: number) => boolean, now = Date.now()): Promise<number> {
  const old = (await listLeftovers(isLive)).filter(l => l.folder && l.reason !== "unknown" && now - Date.parse(l.at) > days * 86_400_000);
  if (!old.length) return 0;
  const { removed } = await removeLeftovers(old, "folder", isLive);
  if (removed) await write("dispatcher", "system", st => { addMessage(st, { from: "dispatcher", to: "all", text: t("cleanup.expired", { count: removed, days }) }); });
  return removed;
}
