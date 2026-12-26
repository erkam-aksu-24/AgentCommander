import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, trimText, type Env } from "../body.js";
import { HUMAN, PRIORITIES, act } from "../runtime.js";
import { TASK_STATUSES, depsCreateCycle, type Task, type TaskStatus } from "../../store.js";
import { abandonTaskRuns } from "../../dispatcher.js";
import { knownModels, parseQualified, validModel } from "../../models.js";
import { MAX_SKILLS_PER_TASK } from "../../skills.js";
import { read } from "../../db/tx.js";
import { isArchived } from "../../projects.js";
import { t } from "../../i18n/index.js";

const TaskBody = z.object({
  title: f.text(200),
  description: f.text(4000),
  assignee: f.text(64),
  project: f.text(60),
  priority: f.text(10),
  level: f.any(),
  model: f.text(200),
  team: f.text(40)
});

const TaskDeleteBody = z.object({
  id: f.any()
});

const TaskUpdateBody = z.object({
  status: f.text(20),
  note: f.text(2000),
  priority: f.text(10),
  level: f.any(),
  skills: f.list(),
  dependsOn: f.any(),
  team: f.any(),
  model: f.any(),
  assignee: f.any()
});

export const tasksRoutes = new Hono<Env>();

tasksRoutes.post("/api/task", async c => {
  const b = await readJson(c, TaskBody);
  if (!b.title) return bad(c, "title required");
  const assignee = b.assignee || null;
  const project = b.project || undefined;
  const priority = (PRIORITIES as readonly string[]).includes(b.priority) ? (b.priority as (typeof PRIORITIES)[number]) : undefined;
  const lv = Number(b.level);
  const level = Number.isInteger(lv) && lv >= 1 && lv <= 6 ? lv : undefined;
  const model = b.model;
  const teamIn = b.team;
  if (teamIn && !(await read(st => st.teams.get(teamIn)))) return bad(c, t("http.unknownTeam", { names: teamIn }));
  if (model) {
    const q = parseQualified(model);
    if (!q || !validModel(q.engine, q.model, await knownModels())) return bad(c, t("http.unknownModel", { model }));
  }
  const r = await act(st => {
    const projects = st.projects.all(); // checked here: the project cannot change before the insert
    if (project && !Object.hasOwn(projects, project)) return { error: t("http.unknownProject", { name: project }) };
    if (isArchived(projects, project)) return { error: t("http.projectArchived", { name: project! }) };
    const now = new Date().toISOString();
    return { id: st.tasks.insert({
      title: b.title,
      description: b.description,
      status: "todo" as TaskStatus,
      assignee,
      createdBy: HUMAN,
      createdAt: now,
      updatedAt: now,
      log: [],
      ...(project ? { project } : {}),
      ...(priority ? { priority } : {}),
      ...(level ? { level } : {}),
      ...(model ? { model } : {}),
      ...(teamIn ? { team: teamIn } : {})
    }).id };
  });
  if ("error" in r) return bad(c, r.error!);
  return json(c, 200, { ok: true, id: r.id });
});

// Registered before /:id so /api/task/delete is matched explicitly first.
tasksRoutes.post("/api/task/delete", async c => {
  const b = await readJson(c, TaskDeleteBody);
  const id = Number(b.id);
  abandonTaskRuns(id); // stop its worker first, so the run's end does not touch a task that is gone
  const r = await act(st => st.tasks.delete(id));
  return r ? json(c, 200, { ok: true }) : json(c, 404, { error: "task not found" });
});

// Human gate: tasks an agent created while permission mode was "full" (see src/index.ts) run only after this approval.
tasksRoutes.post("/api/task/:id{[0-9]+}/approve", async c => {
  const id = Number(c.req.param("id"));
  const r = await act(st => {
    const tk = st.tasks.get(id);
    if (!tk) return false;
    if (tk.needsApproval) {
      const now = new Date().toISOString();
      st.tasks.update(id, { needsApproval: undefined, updatedAt: now });
      st.tasks.addLog(id, { by: HUMAN, at: now, note: t("http.tasks.approvedNote") });
    }
    return true;
  });
  return r ? json(c, 200, { ok: true }) : json(c, 404, { error: "task not found" });
});

tasksRoutes.post("/api/task/:id{[0-9]+}", async c => {
  const b = await readJson(c, TaskUpdateBody);
  const id = Number(c.req.param("id"));
  const status = b.status as TaskStatus | "";
  if (status && !(TASK_STATUSES as readonly string[]).includes(status)) return bad(c, "bad status");
  const note = b.note;
  const prio = b.priority;
  if (prio && !(PRIORITIES as readonly string[]).includes(prio)) return bad(c, "bad priority");
  const hasLevel = b.level !== undefined, lvN = Number(b.level);
  if (hasLevel && b.level !== "" && b.level !== null && !(Number.isInteger(lvN) && lvN >= 1 && lvN <= 6)) return bad(c, "bad level");
  const hasSkills = b.skills !== undefined;
  const skillNames = b.skills ?? [];
  if (hasSkills) {
    if (skillNames.length > MAX_SKILLS_PER_TASK) return bad(c, t("http.tasks.tooManySkills", { max: MAX_SKILLS_PER_TASK }));
    if (skillNames.length) {
      const known = await read(st => st.skills.all());
      const unknown = skillNames.filter(n => !known[n]);
      if (unknown.length) return bad(c, t("http.unknownSkill", { names: unknown.join(", ") }));
    }
  }
  const hasDeps = Array.isArray(b.dependsOn);
  const depIds = hasDeps ? [...new Set((b.dependsOn as unknown[]).map(Number).filter(n => Number.isInteger(n) && n > 0))] : [];
  const hasTeam = typeof b.team === "string", teamV = trimText(b.team, 40);
  if (hasTeam && teamV && !(await read(st => st.teams.get(teamV)))) return bad(c, t("http.unknownTeam", { names: teamV }));
  const hasModel = typeof b.model === "string", modelV = trimText(b.model, 200);
  if (hasModel && modelV) {
    const q = parseQualified(modelV);
    if (!q || !validModel(q.engine, q.model, await knownModels())) return bad(c, t("http.unknownModel", { model: modelV }));
  }
  const r = await act(st => {
    const tk = st.tasks.get(id);
    if (!tk) return { err: 404 as const, msg: "task not found" };
    if (hasDeps && depIds.length) {
      const allTasks = st.tasks.list();
      const missing = depIds.filter(d => !allTasks.some(x => x.id === d));
      if (missing.length) return { err: 400 as const, msg: t("http.tasks.unknownTasks", { ids: missing.join(", #") }) };
      if (depIds.includes(id)) return { err: 400 as const, msg: t("http.tasks.selfDependency") };
      const cyc = depsCreateCycle(allTasks, id, depIds);
      if (cyc !== null) return { err: 400 as const, msg: t("http.tasks.dependencyCycle", { id: cyc }) };
    }
    if (status && status !== "in_progress") abandonTaskRuns(id); // stop the old worker BEFORE the task becomes todo again, so the dispatcher cannot start a new run that this would then kill
    const now = new Date().toISOString();
    const patch: Partial<Omit<Task, "id" | "log">> = { updatedAt: now };
    if (status === "todo" && tk.status !== "todo") patch.attemptsSince = st.runs.nextId(); // a human reopened it: fresh attempts
    if (status) patch.status = status;
    if (status === "todo" && tk.status === "review") { // sent back: the next worker continues from the reviewed work
      const last = st.runs.list({ kind: "worker", taskId: id }).at(-1);
      if (last) patch.rework = { runId: last.id, by: HUMAN };
    }
    if (status === "done") patch.rework = undefined;
    if (prio) patch.priority = prio as (typeof PRIORITIES)[number];
    if (hasLevel) patch.level = b.level === "" || b.level === null ? undefined : lvN;
    if (hasModel) patch.model = modelV || undefined;
    if (hasTeam) patch.team = teamV || undefined;
    if (hasDeps) patch.dependsOn = depIds.length ? depIds : undefined;
    if (hasSkills) patch.skills = skillNames.length ? skillNames : undefined;
    if (typeof b.assignee === "string") patch.assignee = trimText(b.assignee, 64) || null;
    st.tasks.update(id, patch);
    if (note) st.tasks.addLog(id, { by: HUMAN, at: now, note });
    return { err: 0 as const };
  });
  return r.err ? json(c, r.err, { error: r.msg }) : json(c, 200, { ok: true });
});
