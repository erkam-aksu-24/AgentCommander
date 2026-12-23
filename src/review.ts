/**
 * The user's review of a finished task: what its branch changes, approving it (the branch is really merged into the project), and
 * sending it back with line comments. Nothing here touches the project folder unless the merge can go through:
 *  - an approval is bound to the commit the user looked at (`head`); if the branch moved meanwhile it is refused;
 *  - conflicts are found with `git merge-tree`, which writes no files, before the real merge starts;
 *  - git itself refuses a merge that would overwrite uncommitted changes, and leaves them as they are.
 */
import { commitWorkerChanges, gitRun, isDirty, isManagedWorktree, isMerged } from "./worktrees.js";
import { fileDiff, listChanges, resolveSource, type ChangedFile, type Source } from "./changes.js";
import type { Project, ReviewComment, Run, Task, TaskRework } from "./store.js";
import { read } from "./db/tx.js";
import { t } from "./i18n/index.js";

/**
 * branch = the task has its own branch: approving merges it. folder = the worker changed the project folder itself: there is a diff
 * but nothing to merge. none = no diff can be shown (no git, no project, or the branch is gone).
 */
export type ReviewMode = "branch" | "folder" | "none";
export interface ReviewInfo {
  mode: ReviewMode;
  runId?: number;
  branch?: string;
  /** The project branch an approval merges into. */
  target?: string;
  /** Commit of the task branch the shown diff belongs to; sent back with the approval. */
  head?: string;
  /** The branch is already part of the project (e.g. the manager merged it). */
  merged?: boolean;
  /** The worktree holds changes that are not on the branch yet. */
  uncommitted?: boolean;
  /** Files that conflict with the project's current state. */
  conflicts?: string[];
  files: ChangedFile[];
  truncated?: boolean;
  note?: string;
}

interface Ctx { task: Task; run?: Run; project?: Project }

const context = (taskId: number): Promise<Ctx | undefined> => read(st => {
  const task = st.tasks.get(taskId);
  if (!task) return undefined;
  const run = st.runs.list({ kind: "worker", taskId }).at(-1);
  const project = task.project ? st.projects.get(task.project) : undefined;
  return { task, ...(run ? { run } : {}), ...(project ? { project } : {}) };
});

const revParse = async (repo: string, ref: string): Promise<string> => {
  const r = await gitRun(repo, ["rev-parse", "--verify", "-q", ref]);
  return r.code === 0 ? r.stdout.trim() : "";
};
const lines = (s: string) => s.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

/** The task branch of the newest worker run and its tip, when it still exists. */
async function branchTip(c: Ctx): Promise<{ repo: string; branch: string; head: string } | null> {
  if (!c.project?.git || !c.run?.branch) return null;
  const head = await revParse(c.project.path, `refs/heads/${c.run.branch}`);
  return head ? { repo: c.project.path, branch: c.run.branch, head } : null;
}

/** The diff an approval brings in: from where the branch left the project (or, once merged, from the commit the run started at). */
async function branchSource(c: Ctx, b: { repo: string; head: string }, merged: boolean): Promise<Source> {
  const fork = merged ? "" : (await gitRun(b.repo, ["merge-base", "HEAD", b.head])).stdout.trim();
  return { dir: b.repo, base: fork || c.run!.baseCommit || b.head, head: b.head, git: true, live: false, label: "" };
}

/** Files that would conflict, [] when the merge is clean, null when this git cannot tell without touching files (before 2.38). */
async function conflictFiles(repo: string, head: string): Promise<string[] | null> {
  const r = await gitRun(repo, ["-c", "core.quotepath=false", "merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", head]);
  if (r.code === 0) return [];
  if (r.code !== 1) return null;
  return [...new Set(lines(r.stdout).slice(1))]; // the first line is the tree id
}

const uncommittedIn = async (run: Run | undefined): Promise<boolean> =>
  !!run?.branch && isManagedWorktree(run.workdir) && (await isDirty(run.workdir)) === true;

async function folderSource(c: Ctx): Promise<Source | null> {
  if (!c.project || !c.run || c.run.branch) return null;
  const src = await resolveSource({ projects: { [c.project.name]: c.project }, runs: [c.run] }, `run:${c.run.id}`);
  return "error" in src || !src.git ? null : src;
}

export async function reviewInfo(taskId: number): Promise<ReviewInfo | null> {
  const c = await context(taskId);
  if (!c) return null;
  const runId = c.run ? { runId: c.run.id } : {};
  const b = await branchTip(c);
  if (b) {
    const merged = (await isMerged(b.repo, b.head)) === true;
    const ch = await listChanges(await branchSource(c, b, merged));
    const conflicts = merged ? [] : await conflictFiles(b.repo, b.head);
    const target = (await gitRun(b.repo, ["symbolic-ref", "--short", "-q", "HEAD"])).stdout.trim();
    return {
      mode: "branch", ...runId, branch: b.branch, head: b.head, merged, files: ch.files, truncated: ch.truncated,
      ...(target ? { target } : {}), ...(ch.note ? { note: ch.note } : {}),
      ...(conflicts?.length ? { conflicts } : {}), ...((await uncommittedIn(c.run)) ? { uncommitted: true } : {})
    };
  }
  if (c.run?.branch) return { mode: "none", ...runId, files: [], note: t("changes.branchGone", { branch: c.run.branch }) };
  const src = await folderSource(c);
  if (!src) return { mode: "none", ...runId, files: [] };
  const ch = await listChanges(src);
  return { mode: "folder", ...runId, files: ch.files, truncated: ch.truncated, ...(ch.note ? { note: ch.note } : {}) };
}

export async function reviewDiff(taskId: number, file: string, head: string): Promise<{ diff: string; truncated: boolean } | { error: string }> {
  const c = await context(taskId);
  if (!c) return { error: "task not found" };
  const b = await branchTip(c);
  if (b) {
    if (b.head !== head) return { error: t("review.changed") };
    return fileDiff(await branchSource(c, b, (await isMerged(b.repo, b.head)) === true), file);
  }
  const src = await folderSource(c);
  return src ? fileDiff(src, file) : { error: t("changes.fileNotChanged") };
}

const merging = new Set<string>(); // repositories this process is merging into right now

export type MergeResult = { ok: true; merged: boolean } | { ok: false; error: string };

/**
 * Merges the task's branch into the project's current branch. ok + merged: false = there was nothing to merge (no branch of its own,
 * or already merged). `head` is the commit the user reviewed; without it (a quick approval from the board) the branch's tip is taken.
 */
export async function mergeTask(taskId: number, head?: string): Promise<MergeResult> {
  const c = await context(taskId);
  if (!c) return { ok: false, error: "task not found" };
  const b = await branchTip(c);
  if (!b) return { ok: true, merged: false };
  const { repo, branch } = b;
  if (merging.has(repo)) return { ok: false, error: t("review.busy") };
  merging.add(repo);
  try {
    if (await uncommittedIn(c.run)) { // work the branch does not have yet: put it there and let the user look at it first
      const r = await commitWorkerChanges(c.run!.workdir, `#${c.task.id}: ${c.task.title.slice(0, 200)}`);
      if (r && "error" in r) return { ok: false, error: t("review.commitFailed", { error: r.error }) };
      if (r) return { ok: false, error: t("review.changed") };
    }
    const tip = await revParse(repo, `refs/heads/${branch}`);
    if (!tip || (head && head !== tip)) return { ok: false, error: t("review.changed") };
    if ((await isMerged(repo, tip)) === true) return { ok: true, merged: false };
    if (await revParse(repo, "MERGE_HEAD") || await revParse(repo, "CHERRY_PICK_HEAD")) return { ok: false, error: t("review.gitBusy", { path: repo }) };
    if (!(await gitRun(repo, ["symbolic-ref", "-q", "HEAD"])).stdout.trim()) return { ok: false, error: t("review.detached", { path: repo }) };
    const conflicts = await conflictFiles(repo, tip);
    if (conflicts?.length) return { ok: false, error: t("review.conflict", { files: conflicts.slice(0, 10).join(", ") }) };
    if (conflicts === null) { // cannot be checked in advance: aborting a failed merge is only safe when nothing is uncommitted
      const st = await gitRun(repo, ["status", "--porcelain", "--untracked-files=no"]);
      if (st.code !== 0 || st.stdout.trim()) return { ok: false, error: t("review.dirty", { files: lines(st.stdout).slice(0, 10).join(", ") }) };
    }
    const ident: string[] = [];
    if ((await gitRun(repo, ["config", "user.name"])).code !== 0) ident.push("-c", "user.name=AgentCommander");
    if ((await gitRun(repo, ["config", "user.email"])).code !== 0) ident.push("-c", "user.email=agentcommander@localhost");
    const m = await gitRun(repo, [...ident, "merge", "--no-ff", "-q", "-m", `Merge #${c.task.id}: ${c.task.title.slice(0, 200)} (${branch})`, tip], 5 * 60_000); // the repository's own hooks may run
    if (m.code === 0) return { ok: true, merged: true };
    if (await revParse(repo, "MERGE_HEAD") === tip) { // stopped halfway (a conflict on an old git, a commit hook that refused)
      const files = lines((await gitRun(repo, ["-c", "core.quotepath=false", "diff", "--name-only", "--diff-filter=U"])).stdout);
      await gitRun(repo, ["merge", "--abort"]);
      if (files.length) return { ok: false, error: t("review.conflict", { files: files.slice(0, 10).join(", ") }) };
    }
    // git lists the files it refuses to overwrite one per line, indented with a tab
    const blocked = m.stderr.split(/\r?\n/).filter(l => l.startsWith("\t")).map(l => l.trim());
    if (blocked.length) return { ok: false, error: t("review.dirty", { files: blocked.slice(0, 10).join(", ") }) };
    return { ok: false, error: t("review.mergeFailed", { error: (m.stderr || m.stdout).trim().slice(0, 400) }) };
  } finally { merging.delete(repo); }
}

// ------------------------------------------------------------ sending back ----

export const MAX_COMMENTS = 50;
export const COMMENT_MAX = 1000;
/** All comments and the general note together: they go into the worker's prompt, which has to fit on a command line. */
export const REQUEST_MAX = 8000;

/** Comments from the request body; null when something in them is invalid. */
export function parseComments(v: unknown): ReviewComment[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_COMMENTS) return null;
  const out: ReviewComment[] = [];
  for (const x of v as unknown[]) {
    if (typeof x !== "object" || x === null) return null;
    const { file, line, side, code, text } = x as Record<string, unknown>;
    if (typeof file !== "string" || !file || file.length > 500 || /[\r\n]/.test(file)) return null;
    if (typeof line !== "number" || !Number.isInteger(line) || line < 1) return null;
    if (typeof text !== "string" || !text.trim() || text.length > COMMENT_MAX) return null;
    out.push({ file, line, side: side === "old" ? "old" : "new", code: typeof code === "string" ? code.replace(/[\r\n]+/g, " ").slice(0, 200) : "", text: text.trim() });
  }
  return out;
}

const place = (c: ReviewComment) => `${c.file}:${c.line}`;

/** The request as one text for the task's history. */
export const requestLog = (note: string, comments: ReviewComment[]): string =>
  [t("review.requested"), note, ...comments.map(c => `• ${place(c)}${c.side === "old" ? ` (${t("review.removedLine")})` : ""} — ${c.text}`)].filter(Boolean).join("\n");

/** For the worker that continues a task sent back from review. `resumed`: its folder already contains the reviewed work. */
export function reworkNote(r: TaskRework, resumed: boolean): string {
  const quote = (s: string) => s.replaceAll("`", "'").trim();
  return [
    "This task was reviewed and sent back. Do what the review asks; it wins over the original task text where they differ.",
    resumed
      ? "Your folder already contains the reviewed work: change what is asked and keep the rest, do not start over."
      : "The reviewed work could not be carried over to your folder: check what is there before you start.",
    r.note ? `Review note:\n${r.note}` : r.comments?.length ? "" : "No separate request was written: look for the reason in the notes below.",
    r.comments?.length
      ? `Comments on single lines (line numbers are those of the reviewed version):\n${r.comments.map((c, i) => `${i + 1}. ${place(c)}${c.side === "old" ? " (a line the work removed)" : ""}${quote(c.code) ? ` \`${quote(c.code)}\`` : ""}\n   ${c.text.replace(/\n/g, "\n   ")}`).join("\n")}`
      : "",
    r.conflict && resumed ? `The work also conflicts with the project's branch \`${r.conflict.target}\` in: ${r.conflict.files.join(", ")}. In your folder run \`git merge ${r.conflict.target}\`, resolve the conflicts so that both sides' intent is kept, leave no conflict markers, and commit the merge. Do not touch the project's own folder.` : ""
  ].filter(Boolean).join("\n");
}
