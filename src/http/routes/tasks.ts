import { Hono } from "hono";
import * as z from "zod/v4";
import { f, json, readJson, type Env } from "../body.js";
import { HUMAN, PRIORITIES, act } from "../runtime.js";
import { TASK_STATUSES, depsCreateCycle, readState, removeTask, type TaskStatus } from "../../store.js";
import { abandonTaskRuns } from "../../dispatcher.js";
import { parseQualified, refreshModels, validModel } from "../../models.js";
import { MAX_SKILLS_PER_TASK } from "../../skills.js";

const TaskBody = z.object({
  title: f.text(200),
  description: f.text(4000),
  assignee: f.text(64),
  project: f.text(60),
  priority: f.text(10),
  level: f.any(),
  model: f.text(90),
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

const bad = (c: Parameters<typeof json>[0], msg: string) => json(c, 400, { error: msg });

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
  if (teamIn && !(await readState()).teams[teamIn]) return bad(c, "Bilinmeyen takım: " + teamIn);
  if (model) {
    const q = parseQualified(model);
    if (!q || !validModel(q.engine, q.model, await refreshModels(HUMAN))) return bad(c, "Bilinmeyen model: " + model);
  }
  const id = await act(s => {
    const now = new Date().toISOString();
    const t = {
      id: s.nextTaskId++,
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
    };
    s.tasks.push(t);
    return t.id;
  });
  return json(c, 200, { ok: true, id });
});

// Registered before /:id so /api/task/delete is matched explicitly first.
tasksRoutes.post("/api/task/delete", async c => {
  const b = await readJson(c, TaskDeleteBody);
  const id = Number(b.id);
  abandonTaskRuns(id); // stop its worker first, so the run's end does not touch a task that is gone
  const r = await act(s => removeTask(s, id));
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
    if (skillNames.length > MAX_SKILLS_PER_TASK) return bad(c, `Bir göreve en fazla ${MAX_SKILLS_PER_TASK} beceri atanır.`);
    const known = (await readState()).skills;
    const unknown = skillNames.filter(n => !known[n]);
    if (unknown.length) return bad(c, "Bilinmeyen beceri: " + unknown.join(", "));
  }
  const hasDeps = Array.isArray(b.dependsOn);
  let depIds: number[] = [];
  if (hasDeps) {
    depIds = [...new Set((b.dependsOn as unknown[]).map(Number).filter(n => Number.isInteger(n) && n > 0))];
    const st = await readState();
    const missing = depIds.filter(d => !st.tasks.some(x => x.id === d));
    if (missing.length) return bad(c, "Bilinmeyen görev: #" + missing.join(", #"));
    if (depIds.includes(id)) return bad(c, "Bir görev kendine bağlı olamaz.");
    const cyc = depsCreateCycle(st.tasks, id, depIds);
    if (cyc !== null) return bad(c, "Bu bağımlılık döngü oluşturur (#" + cyc + ").");
  }
  const hasTeam = typeof b.team === "string", teamV = hasTeam ? (b.team as string).trim().slice(0, 40) : "";
  if (hasTeam && teamV && !(await readState()).teams[teamV]) return bad(c, "Bilinmeyen takım: " + teamV);
  const hasModel = typeof b.model === "string", modelV = hasModel ? (b.model as string).trim().slice(0, 90) : "";
  if (hasModel && modelV) {
    const q = parseQualified(modelV);
    if (!q || !validModel(q.engine, q.model, await refreshModels(HUMAN))) return bad(c, "Bilinmeyen model: " + modelV);
  }
  if (status && status !== "in_progress") abandonTaskRuns(id); // stop the old worker BEFORE the task becomes todo again, so the dispatcher cannot start a new run that this would then kill
  const r = await act(s => {
    const t = s.tasks.find(x => x.id === id);
    if (!t) return false;
    if (status === "todo" && t.status !== "todo") t.attemptsSince = s.nextRunId; // a human reopened it: fresh attempts
    if (status) t.status = status;
    if (prio) t.priority = prio as (typeof PRIORITIES)[number];
    if (hasLevel) { if (b.level === "" || b.level === null) delete t.level; else t.level = lvN; }
    if (hasModel) { if (modelV) t.model = modelV; else delete t.model; }
    if (hasTeam) { if (teamV) t.team = teamV; else delete t.team; }
    if (hasDeps) { if (depIds.length) t.dependsOn = depIds; else delete t.dependsOn; }
    if (hasSkills) { if (skillNames.length) t.skills = skillNames; else delete t.skills; }
    if (typeof b.assignee === "string") t.assignee = b.assignee.trim().slice(0, 64) || null;
    if (note) t.log.push({ by: HUMAN, at: new Date().toISOString(), note });
    t.updatedAt = new Date().toISOString();
    return true;
  });
  return r ? json(c, 200, { ok: true }) : json(c, 404, { error: "task not found" });
});
