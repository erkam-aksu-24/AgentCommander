/**
 * Automatic manager runs started by the dispatcher tick (settings.autoReview): review of tasks that reached `review`, and triage of
 * `blocked` tasks. Each run takes the single manager slot; a failed manager run backs these off for a few minutes.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type Project, type Task, type Team } from "../store.js";
import { addMessage } from "../chat.js";
import { budgetStates, overBudget } from "../budget.js";
import { activeProjects, isArchived, onHold } from "../projects.js";
import { read, write } from "../db/tx.js";
import type { Store } from "../db/api.js";
import { reviewPrompt, triagePrompt } from "../prompts.js";
import { gateReviewNote } from "../gate.js";
import { loadSkillsForManager } from "../skills.js";
import { humanNotes, insertManagerRun, managerMemory } from "./common.js";
import { afterManagerGit } from "./housekeeping.js";
import { buildOrFail, executeManager } from "./manager-runner.js";
import { managerBackingOff, reviewAttempts, withManagerSlot } from "./state.js";
import { t } from "../i18n/index.js";

const TRIAGE_BATCH = 6; // blocked tasks the manager looks at in one run
const TRIAGE_MAX = 3; // automatic diagnoses per task (each one may reopen it)

/**
 * One batch of eligible tasks from a single project: the project of the first eligible task (undefined when it has none or it no
 * longer exists) and up to `max` eligible tasks of that same project.
 */
export function projectBatch(eligible: Task[], projects: Record<string, Project>, max: number): { proj: string | undefined; tasks: Task[] } {
  const validProj = (name?: string) => (name && Object.hasOwn(projects, name) ? name : undefined);
  const proj = validProj(eligible[0]!.project);
  return { proj, tasks: eligible.filter(t => validProj(t.project) === proj).slice(0, max) };
}

/** Prompt scope of a batch: its project and the teams of that project or of the batch's tasks; without a project, everything outside the archive. */
export function batchScope(proj: string | undefined, tasks: Task[], projects: Record<string, Project>, teams: Record<string, Team>) {
  const inScope = ([name, team]: [string, Team]) =>
    proj ? team.project === proj || tasks.some(t => t.team === name) : !isArchived(projects, team.project);
  return {
    projects: proj ? { [proj]: projects[proj]! } : activeProjects(projects),
    teams: Object.fromEntries(Object.entries(teams).filter(inScope))
  };
}

/** The manager already recommended this task's newest work; it now waits for the user, who has the last word in the project. */
const recommended = (st: Store, task: Task): boolean =>
  !!task.opinion && !!task.project && !!st.projects.get(task.project)?.finalApproval && task.opinion.runId === (st.runs.list({ kind: "worker", taskId: task.id }).at(-1)?.id ?? 0);

export function maybeStartReview(): Promise<void> {
  if (managerBackingOff()) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartReviewWithSlot(handOff));
}

async function maybeStartReviewWithSlot(handOff: () => () => void) {
  const snap = await read(st => {
    const settings = st.settings.get();
    if (!settings.autoReview) return null;
    const budgets = budgetStates(st), projects = st.projects.all();
    const eligible = st.tasks.list({ status: "review" }).filter(t => !onHold(projects, t.project) && !overBudget(budgets, t.project) && (reviewAttempts.get(t.id) ?? 0) < 2 && !recommended(st, t));
    if (!eligible.length) return null;
    const { proj, tasks } = projectBatch(eligible, projects, 8);
    const notes = humanNotes(st, proj);
    const checks = Object.fromEntries(tasks.map(t => [t.id, gateReviewNote(st.runs.list({ kind: "worker", taskId: t.id }).at(-1)?.gate)]));
    return {
      checks,
      settings,
      proj,
      tasks,
      projects,
      teams: st.teams.all(),
      skills: st.skills.all(),
      notes,
      memory: managerMemory(st, proj, tasks.map(tk => tk.title).join("\n"), notes.join("\n"))
    };
  });
  if (!snap) return;
  const { settings, proj, tasks, projects, teams, notes, memory } = snap;
  const projDir = proj ? projects[proj]!.path : undefined;
  let cwd = COLLAB_DIR;
  if (projDir) { try { await fs.access(projDir); cwd = projDir; } catch { /* missing */ } }
  const dirs = [...new Set([...(projDir && cwd === projDir ? [projDir] : []), path.join(COLLAB_DIR, "worktrees")])];
  const run = await write("manager", "manager", st => isArchived(st.projects.all(), proj) ? null : insertManagerRun(st, { kind: "review", taskId: tasks[0]!.id, project: proj, workdir: cwd }));
  if (!run) return;
  const ids = tasks.map(t => t.id);
  const scope = batchScope(proj, tasks, projects, teams);
  const prompt = await buildOrFail(run.id, async () => reviewPrompt(tasks, settings, scope.projects, notes, await loadSkillsForManager(snap), scope.teams, memory, snap.checks));
  void executeManager("review", prompt, run.id, cwd, [...dirs.filter(d => d !== cwd), ...(Object.keys(scope.teams).length ? [path.join(COLLAB_DIR, "bridges")] : [])], run.manager, settings.managerCommands, async () => {
    const after = await read(st => new Map(ids.map(id => { const tk = st.tasks.get(id); return [id, tk && recommended(st, tk) ? undefined : tk] as const; })));
    for (const id of ids) if (after.get(id)?.status === "review") reviewAttempts.set(id, (reviewAttempts.get(id) ?? 0) + 1);
    const stuck = ids.filter(id => (reviewAttempts.get(id) ?? 0) >= 2 && after.get(id)?.status === "review");
    if (stuck.length) await write("manager", "manager", st => {
      const byProj = new Map<string | null, number[]>();
      for (const id of stuck) {
        const tp = after.get(id)?.project;
        const key = tp && st.projects.get(tp) ? tp : null;
        const group = byProj.get(key) ?? [];
        group.push(id);
        byProj.set(key, group);
      }
      for (const [p, group] of byProj) {
        addMessage(st, { from: "manager", to: "all", ...(p ? { project: p } : {}), text: t("chat.autoReviewFailed", { ids: group.join(", #") }) });
      }
    });
    await afterManagerGit(proj);
  }, proj, handOff());
}

/** The manager looks at blocked tasks, finds out why they stopped and reopens them with a fix (or leaves them with a clear note). */
export function maybeStartTriage(): Promise<void> {
  if (managerBackingOff()) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartTriageWithSlot(handOff));
}

async function maybeStartTriageWithSlot(handOff: () => () => void) {
  const snap = await read(st => {
    const settings = st.settings.get();
    if (!settings.autoReview) return null; // same switch as the automatic review
    const budgets = budgetStates(st), projects = st.projects.all();
    const eligible = st.tasks.list({ status: "blocked" }).filter(t => !onHold(projects, t.project) && !overBudget(budgets, t.project) && (t.triages ?? 0) < TRIAGE_MAX && (t.triagedLog ?? -1) !== t.log.length);
    if (!eligible.length) return null;
    const { proj, tasks } = projectBatch(eligible, projects, TRIAGE_BATCH);
    const items = tasks.map(t => ({ task: t, lastOut: st.runs.lastWorkerOutput(t.id)?.output ?? "" }));
    return {
      settings,
      proj,
      tasks,
      items,
      projects,
      teams: st.teams.all(),
      memory: managerMemory(st, proj, tasks.map(tk => tk.title).join("\n"))
    };
  });
  if (!snap) return;
  const { settings, proj, tasks, items, projects, teams, memory } = snap;
  const ids = tasks.map(t => t.id);
  const projsAll = proj ? [projects[proj]!] : [];
  // a deleted project folder cannot be a working directory (spawn would fail with ENOENT); keep only folders that exist
  const projs: Project[] = [];
  for (const p of projsAll) { try { await fs.access(p.path); projs.push(p); } catch { /* missing */ } }
  const cwd = projs.length === 1 ? projs[0]!.path : COLLAB_DIR;
  const dirs = [...new Set([...projs.map(p => p.path), COLLAB_DIR])].filter(d => d !== cwd);
  const run = await write("manager", "manager", st => {
    if (isArchived(st.projects.all(), proj)) return null;
    const r = insertManagerRun(st, { kind: "triage", taskId: ids[0]!, project: proj, workdir: cwd });
    for (const id of ids) {
      const t = st.tasks.get(id);
      if (t) st.tasks.update(id, { triages: (t.triages ?? 0) + 1, triagedLog: t.log.length });
    }
    return r;
  });
  if (!run) return;
  const scope = batchScope(proj, tasks, projects, teams);
  const prompt = await buildOrFail(run.id, async () => triagePrompt(items, settings, scope.projects, scope.teams, memory));
  void executeManager("triage", prompt, run.id, cwd, dirs, run.manager, settings.managerCommands, async () => {
    // the manager's own notes are log entries too: remember the length AFTER this run so they do not trigger another diagnosis
    await write("manager", "manager", st => {
      for (const id of ids) {
        const t = st.tasks.get(id);
        if (t) st.tasks.update(id, { triagedLog: t.log.length });
      }
    }).catch(() => undefined);
    await afterManagerGit(proj);
  }, proj, handOff());
}
