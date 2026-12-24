import type { Shape } from "../../core.js";
import type tr from "../tr/worktrees.js";

/** English server messages for worktrees. */
export default {
  /** Commit message of the snapshot taken before a worktree is removed (persisted in git history). */
  snapshotCommit: "AgentCommander: remaining changes of run {label} (before the worktree is removed)",
  statusFailed: "could not read git status",
  addFailed: "git add failed",
  commitFailed: "git commit failed",
  mergeCheck: {
    /** Prefix of the merge-check task note; also matched against existing notes to avoid duplicates. */
    mark: "Merge check",
    dirty: "there are uncommitted changes in the working folder ({workdir})",
    notMerged: "the \"{branch}\" branch has not been merged into the project's current branch",
    note: "{mark}: the task is \"done\" but {why}. The work may not have reached the main branch; merge the branch by hand (git merge --no-ff {branch}) or reopen the task. The worktree was not deleted."
  }
} satisfies Shape<typeof tr>;
