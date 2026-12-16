import type { Shape } from "../../core.js";
import type tr from "../tr/changes.js";

/** English server messages for changes. */
export default {
  invalidSource: "Invalid source.",
  projectNotFound: "Project not found.",
  projectFolderNotFound: "Project folder not found: {path}",
  runNotFound: "Run not found.",
  runLabel: "#{task} · run {run}",
  branchGone: "The branch and run folder no longer exist: {branch}",
  runFolderGone: "This run's folder no longer exists.",
  notGit: "This folder is not a git repository; change tracking requires git (preview still works).",
  diffFailed: "The comparison could not be made (there may be no commit yet): {error}",
  fileNotChanged: "This file is not in the change list.",
  fileMissing: "File not found.",
  /** Shown inside the preview iframe by the preview server. */
  previewFileMissing: "File not found: {path}",
  previewNoIndex: "There is no static index.html in this folder. Run the app and type its address (e.g. http://127.0.0.1:5080) into the address box at the top of the panel."
} satisfies Shape<typeof tr>;
