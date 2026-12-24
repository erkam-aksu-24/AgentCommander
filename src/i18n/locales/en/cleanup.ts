import type { Shape } from "../../core.js";
import type tr from "../tr/cleanup.js";

export default {
  changed: "\"{branch}\" changed meanwhile or is in use again; it was left alone. Refresh the list.",
  busy: "Another clean-up is running. Try again in a moment.",
  invalid: "Invalid clean-up request.",
  snapshotFailed: "The uncommitted changes of \"{branch}\" could not be committed; its folder was left alone.",
  folderFailed: "The folder could not be removed, a file in it may be open: {folder}",
  branchFailed: "The branch \"{branch}\" could not be deleted.",
  folderNote: "The working folder was removed; the work is on the branch \"{branch}\" ({sha}).",
  branchNote: "Task branch deleted: {branch}. To bring it back, in the project folder: git branch {branch} {sha} (git drops deleted work for good after a while).",
  expired: { one: "{count} old task folder was removed (untouched for more than {days} days). Its branch is kept.", other: "{count} old task folders were removed (untouched for more than {days} days). Their branches are kept." }
} satisfies Shape<typeof tr>;
