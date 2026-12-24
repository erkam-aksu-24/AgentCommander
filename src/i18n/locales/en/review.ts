import type { Shape } from "../../core.js";
import type tr from "../tr/review.js";

/** English server messages for the user's review of a task. */
export default {
  notInReview: "The task is no longer in review; check its current state on the board.",
  changed: "The work changed after you looked at it. The new version is loaded; look at it and approve again.",
  busy: "Another merge is running in this project. Try again in a moment.",
  commitFailed: "Could not add the uncommitted changes in the task folder to its branch: {error}",
  gitBusy: "The project folder has an unfinished merge ({path}). Finish or abort it first.",
  detached: "The project folder is not on a branch ({path}). Switch to the branch to merge into first.",
  conflict: "Not merged: these files conflict with the project's current state: {files}. The project folder was not touched.",
  dirty: "Not merged: the project folder has uncommitted changes of yours: {files}. Commit them or put them aside (git stash) first.",
  mergeFailed: "Could not merge: {error}",
  merged: "Approved, the branch was merged into the project.",
  approved: "Approved.",
  requested: "Changes requested:",
  removedLine: "removed line",
  emptyRequest: "Write what should change, or comment on at least one line.",
  invalidRequest: "The request is invalid or too long: at most {comments} comments, {each} characters per comment, {total} characters in total."
} satisfies Shape<typeof tr>;
