import type { ApiState, ReviewComment, Run, Task } from "../api/types";

/** One line of a diff with its line number in the old and/or new version (missing on header rows). */
export type ReviewRow = { cls: "meta" | "hunk" | "add" | "del" | "ctx"; text: string; old?: number; new?: number };
export type ParsedDiff = { rows: ReviewRow[]; cut: boolean };

const MAX_ROWS = 4000;

/**
 * Rows of a unified diff of one file. The hunk header says how many lines follow, so a removed line that itself starts with "--"
 * is not mistaken for a file header.
 */
export function parseDiff(text: string): ParsedDiff {
  const rows: ReviewRow[] = [];
  const lines = text.split("\n");
  let oldNo = 0, newNo = 0, oldLeft = 0, newLeft = 0;
  for (const l of lines) {
    if (rows.length >= MAX_ROWS) return { rows, cut: true };
    if (oldLeft > 0 || newLeft > 0) {
      const c = l[0];
      if (c === "+") { rows.push({ cls: "add", text: l.slice(1), new: newNo++ }); newLeft--; continue; }
      if (c === "-") { rows.push({ cls: "del", text: l.slice(1), old: oldNo++ }); oldLeft--; continue; }
      if (c !== "\\") { rows.push({ cls: "ctx", text: l.slice(1), old: oldNo++, new: newNo++ }); oldLeft--; newLeft--; continue; }
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h) {
      oldNo = Number(h[1]); oldLeft = h[2] === undefined ? 1 : Number(h[2]);
      newNo = Number(h[3]); newLeft = h[4] === undefined ? 1 : Number(h[4]);
      rows.push({ cls: "hunk", text: l });
    } else if (l && !/^(diff |index |--- |\+\+\+ )/.test(l)) rows.push({ cls: "meta", text: l }); // mode changes, "Binary files differ", "\ No newline"
  }
  return { rows, cut: false };
}

/** Where a comment on this row belongs: the new version's line, or the old one's for a removed line. */
export function rowAnchor(r: ReviewRow): { side: "new" | "old"; line: number } | null {
  if (r.new !== undefined) return { side: "new", line: r.new };
  return r.old !== undefined ? { side: "old", line: r.old } : null;
}

export type CommentDraft = Omit<ReviewComment, "text">;
/** What the user wrote for a task and has not sent yet. `head`/`runId` identify the version the comments were made on. */
export type ReviewDraft = { version: string; note: string; comments: ReviewComment[]; editing?: ReviewComment };

export const emptyDraft = (version: string): ReviewDraft => ({ version, note: "", comments: [] });
export const isEmptyDraft = (d: ReviewDraft): boolean => !d.note.trim() && !d.comments.length && !d.editing;

export const sameAnchor = (a: CommentDraft, b: CommentDraft): boolean => a.file === b.file && a.line === b.line && a.side === b.side;

/** Adds the comment, or replaces the one already on that line; an empty text removes it. */
export function putComment(list: ReviewComment[], c: ReviewComment): ReviewComment[] {
  const text = c.text.trim();
  const rest = list.filter(x => !sameAnchor(x, c));
  return text ? [...rest, { ...c, text }].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line) : rest;
}

/** The request to send: a comment still open in the editor counts as written. */
export function requestBody(d: ReviewDraft): { note: string; comments: ReviewComment[] } {
  return { note: d.note.trim(), comments: d.editing?.text.trim() ? putComment(d.comments, d.editing) : d.comments };
}

const KEY = "reviewDraft:";
export function loadDraft(taskId: number): ReviewDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY + taskId) ?? "null") as ReviewDraft | null;
    return d && typeof d.note === "string" && Array.isArray(d.comments) ? d : null;
  } catch { return null; }
}
export function storeDraft(taskId: number, d: ReviewDraft | null) {
  try {
    if (d && !isEmptyDraft(d)) localStorage.setItem(KEY + taskId, JSON.stringify(d));
    else localStorage.removeItem(KEY + taskId);
  } catch { /* storage unavailable */ }
}

export const lastWorkerRun = (s: ApiState, taskId: number): Run | undefined =>
  s.runs.reduce<Run | undefined>((a, r) => (r.taskId === taskId && r.kind === "worker" && (!a || r.id > a.id) ? r : a), undefined);

/** The manager's recommendation, when it is about the task's newest work and the task still waits for the user. */
export function taskOpinion(s: ApiState, t: Task): Task["opinion"] | null {
  return t.status === "review" && t.opinion && t.opinion.runId === (lastWorkerRun(s, t.id)?.id ?? 0) ? t.opinion : null;
}
