/** The user's review of a finished task (review.ts): the diff, "approve and merge", and "request changes". */
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { HUMAN, act } from "../runtime.js";
import { read } from "../../db/tx.js";
import { abandonTaskRuns, sweep } from "../../dispatcher.js";
import { COMMENT_MAX, MAX_COMMENTS, REQUEST_MAX, mergeTask, parseComments, requestLog, reviewDiff, reviewInfo } from "../../review.js";
import { isArchived } from "../../projects.js";
import { t } from "../../i18n/index.js";

const ApproveBody = z.object({
  head: f.text(64)
});

const ChangesBody = z.object({
  note: f.text(REQUEST_MAX + 1),
  comments: f.any()
});

const taskId = (raw: string) => (/^\d{1,15}$/.test(raw) ? Number(raw) : 0);

export const reviewRoutes = new Hono<Env>();

reviewRoutes.get("/api/task/:id/review", async c => {
  const info = await reviewInfo(taskId(c.req.param("id")));
  return info ? json(c, 200, info) : json(c, 404, { error: "task not found" });
});

reviewRoutes.get("/api/task/:id/review/diff", async c => {
  const d = await reviewDiff(taskId(c.req.param("id")), c.req.query("file") ?? "", c.req.query("head") ?? "");
  return "error" in d ? json(c, 404, { error: d.error }) : json(c, 200, d);
});

reviewRoutes.post("/api/task/:id/review/approve", async c => {
  const id = taskId(c.req.param("id"));
  const { head } = await readJson(c, ApproveBody);
  const { task, archived } = await read(st => { const task = st.tasks.get(id); return { task, archived: isArchived(st.projects.all(), task?.project) }; });
  if (!task) return json(c, 404, { error: "task not found" });
  if (archived) return bad(c, t("http.projectArchived", { name: task.project! }));
  if (task.status !== "review") return json(c, 409, { error: t("review.notInReview") });
  const r = await mergeTask(id, head || undefined);
  if (!r.ok) return json(c, 409, { error: r.error });
  abandonTaskRuns(id); // in case the manager sent it back during the merge and a new worker already started
  await act(st => {
    const now = new Date().toISOString();
    // the work is in the project now, whatever happened to the task's status meanwhile
    if (!st.tasks.update(id, { status: "done", updatedAt: now, rework: undefined })) return;
    st.tasks.addLog(id, { by: HUMAN, at: now, note: t(r.merged ? "review.merged" : "review.approved") });
  });
  void sweep(task.project); // removes the worktree that is no longer needed
  return json(c, 200, { ok: true, merged: r.merged });
});

reviewRoutes.post("/api/task/:id/review/changes", async c => {
  const id = taskId(c.req.param("id"));
  const b = await readJson(c, ChangesBody);
  const comments = parseComments(b.comments);
  if (!comments || b.note.length + comments.reduce((n, x) => n + x.text.length, 0) > REQUEST_MAX)
    return bad(c, t("review.invalidRequest", { comments: MAX_COMMENTS, each: COMMENT_MAX, total: REQUEST_MAX }));
  if (!b.note && !comments.length) return bad(c, t("review.emptyRequest"));
  const { conflicts, target } = (await reviewInfo(id)) ?? {};
  const r = await act(st => {
    const task = st.tasks.get(id);
    if (!task) return 404 as const;
    if (isArchived(st.projects.all(), task.project)) return { archived: task.project! };
    if (task.status !== "review") return 409 as const;
    const now = new Date().toISOString();
    const runId = st.runs.list({ kind: "worker", taskId: id }).at(-1)?.id ?? 0;
    st.tasks.update(id, {
      status: "todo", updatedAt: now, assignee: null,
      attemptsSince: st.runs.nextId(), // a human sent it back: fresh attempts
      rework: { runId, by: HUMAN, ...(b.note ? { note: b.note } : {}), ...(comments.length ? { comments } : {}), ...(conflicts && target ? { conflict: { target, files: conflicts.slice(0, 20) } } : {}) }
    });
    st.tasks.addLog(id, { by: HUMAN, at: now, note: requestLog(b.note, comments) });
    return 200 as const;
  });
  if (typeof r === "object") return bad(c, t("http.projectArchived", { name: r.archived }));
  if (r === 404) return json(c, 404, { error: "task not found" });
  return r === 409 ? json(c, 409, { error: t("review.notInReview") }) : json(c, 200, { ok: true });
});
