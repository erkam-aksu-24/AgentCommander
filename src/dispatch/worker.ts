/**
 * Workers: claim the next eligible todo task, prepare its working folder (project folder or a fresh git worktree), run the engine
 * headlessly and move the task on (review / todo for a retry or a fallback / blocked). After a successful run in a worktree, what the
 * worker left uncommitted is committed onto the task branch (commitWorkerChanges) so the merge check can verify it. If the project has
 * automatic checks (gate.ts), they run then, inside the same run: a failed command sends the task back like any failed attempt.
 * A task sent back from review, or by failed checks, continues on top of that attempt's branch instead of starting over.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type RunGate, type State, type Task } from "../store.js";
import { addMessage } from "../chat.js";
import { budgetStates, overBudget } from "../budget.js";
import { onHold } from "../projects.js";
import { read, write } from "../db/tx.js";
import { knownModels, type Route } from "../models.js";
import { workerMemory } from "../memory.js";
import { agentProfile } from "../profiles.js";
import { classifyFailure, clearExhausted, failKindLabel, planFailover, routeTask } from "../failover.js";
import { RUN_TIMEOUT_S, getEngine, type Spawned } from "../engines/index.js";
import { engineStatus } from "../engines/status.js";
import { OUTPUT_CAP } from "../engines/spawn.js";
import { gateActive, gateRetryNote, runGate } from "../gate.js";
import { reworkNote } from "../review.js";
import { workerPrompt, type BridgeCtx, type WorkerTeamCtx } from "../prompts.js";
import { loadWorkerSkills, skillDir } from "../skills.js";
import { peersOf, bridgeOwner, readBridge, channelSince, teamWaiting } from "../teams.js";
import { prepareContext7Files } from "../context7.js";
import { prepareAgySettings, neutralCwd } from "../sandbox.js";
import { killTree } from "../proctree.js";
import { commitWorkerChanges, isCleanWorktree, isManagedWorktree, resetWorktree } from "../worktrees.js";
import { MAX_ATTEMPTS, PERMISSION_RE, PRIORITY_RANK, collabEnv, git, liveFlush, timeoutText, workerLabel } from "./common.js";
import { endProgress, setPhase, startProgress, touchOutput } from "./progress.js";
import { spawnEngine } from "./spawn.js";
import { handles, type Handle } from "./state.js";
import { t } from "../i18n/index.js";

/** `resume`: branch of an earlier attempt to continue from (if it still exists) instead of the project's HEAD. */
async function prepareWorkdir(s: Pick<State, "projects" | "settings">, task: Task, runId: number, label: string, resume?: string): Promise<{ workdir: string; branch?: string; base?: string; resumed?: boolean }> {
  const proj = s.projects[task.project ?? ""];
  if (!proj) {
    const dir = path.join(COLLAB_DIR, "work", "scratch");
    await fs.mkdir(dir, { recursive: true });
    return { workdir: dir };
  }
  if (proj.git && s.settings.worktrees) {
    const base = `${label}-t${task.id}-r${runId}`;
    const branch = `collab/${base}`.replace(/[^\w/.-]/g, "-");
    const dir = path.join(COLLAB_DIR, "worktrees", base.replace(/[^\w.-]/g, "-"));
    await fs.mkdir(path.dirname(dir), { recursive: true });
    // the base stays the commit the earlier attempt started from, so the changes view shows the task's whole work
    const tip = resume ? (await git(proj.path, ["rev-parse", "--verify", "-q", `refs/heads/${resume}`]).catch(() => "")).trim() : "";
    const fork = tip ? (await git(proj.path, ["merge-base", "HEAD", tip]).catch(() => "")).trim() : "";
    const resumed = !!fork && fork !== tip; // a branch without commits of its own has nothing to continue
    const baseCommit = resumed ? fork : (await git(proj.path, ["rev-parse", "HEAD"])).trim();
    await git(proj.path, ["worktree", "add", "-b", branch, dir, ...(resumed ? [tip] : [])]);
    return { workdir: dir, branch, base: baseCommit, resumed };
  }
  return { workdir: proj.path };
}

async function executeWorker(taskId: number, runId: number, route: Route, label: string) {
  startProgress(runId);
  try { await runWorker(taskId, runId, route, label); } catch (e) { endProgress(runId); throw e; }
}

async function runWorker(taskId: number, runId: number, route: Route, label: string) {
  const s0 = await read(st => ({
    task: st.tasks.get(taskId),
    settings: st.settings.get(),
    projects: st.projects.all(),
    teams: st.teams.all(),
    skills: st.skills.all(),
    notes: st.notes.all(),
    memory: workerMemory(st, st.tasks.get(taskId)),
    // newest attempt whose checks finished: if they failed, this run continues from its work
    checked: st.runs.list({ kind: "worker", taskId }).filter(r => r.id < runId && r.gate && r.gate.status !== "running").at(-1),
    runs: st.runs.list({ kind: "worker", taskId })
  }));
  if (!s0.task) { // deleted between the claim and the start
    endProgress(runId);
    await write(label, "worker", st => { st.runs.update(runId, { status: "error", endedAt: new Date().toISOString(), output: t("dispatch.worker.taskDeleted"), stopped: true }); }).catch(() => undefined);
    return;
  }
  const task = s0.task;
  const profile = agentProfile(s0.settings, route.profile);
  const permission = profile?.permission ?? s0.settings.permission;
  const rework = task.rework;
  // checks that failed before the reviewed work was made are history
  const failedCheck = s0.checked?.gate?.status === "failed" && s0.checked.id > (rework?.runId ?? 0) ? s0.checked : undefined;
  const earlier = failedCheck ?? (rework && s0.runs.find(r => r.id === rework.runId));
  let finished = false;
  let gate: RunGate | undefined;
  let gateOut = "";
  let flush: NodeJS.Timeout | undefined;
  let sp: Spawned | undefined;
  const chanBefore: { peer: string; size: number }[] = []; // CHANNEL.md sizes when the worker started, to announce what it wrote
  const readOut = () => (sp?.read() ?? "") + gateOut;
  /** taskStatus "retry": a failed attempt that may be retried → todo, or blocked once MAX_ATTEMPTS attempts have failed. */
  const finish = async (status: "ok" | "error", note: string, taskStatus: "review" | "blocked" | "todo" | "retry", branch?: string, stopped?: boolean) => {
    if (finished) return;
    finished = true;
    if (flush) clearInterval(flush);
    const orphan = handles.get(runId)?.orphan === true;
    handles.delete(runId);
    endProgress(runId);
    const out = readOut();
    const usage = sp?.usage?.();
    for (const c of chanBefore) { // team messages the worker appended → show them in the dashboard feed
      const added = await channelSince(task.team ?? "", c.peer, c.size).catch(() => "");
      if (added) await write("dispatcher", "system", st => { addMessage(st, { from: "dispatcher", to: "all", text: t("chat.teamChannel", { team: task.team ?? "undefined", peer: c.peer, text: added.slice(0, 700) }), ...(task.project ? { project: task.project } : {}) }); }).catch(() => undefined);
    }
    await write(label, "worker", st => {
      const now = new Date().toISOString();
      st.runs.update(runId, { status, endedAt: now, output: out, pid: undefined, ...(gate ? { gate } : {}), ...(usage ? { usage } : {}), ...(stopped ? { stopped: true } : {}) });
      const tk = orphan ? undefined : st.tasks.get(taskId);
      if (tk) {
        let next: "review" | "blocked" | "todo" = taskStatus === "retry" ? "todo" : taskStatus;
        let tail = "";
        if (taskStatus === "retry") {
          const n = st.runs.attempts(taskId, tk.attemptsSince ?? 0); // includes this run
          if (n >= MAX_ATTEMPTS) { next = "blocked"; tail = "\n" + t("dispatch.worker.gaveUp", { max: MAX_ATTEMPTS }); }
          else tail = "\n" + t("dispatch.worker.attempt", { n, max: MAX_ATTEMPTS });
        }
        st.tasks.update(taskId, { status: next, updatedAt: now, ...(next === "todo" ? { assignee: null } : {}), ...(next === "review" ? { rework: undefined } : {}) });
        st.tasks.addLog(taskId, { by: label, at: now, note: note + tail + (branch ? "\n" + t("dispatch.worker.branch", { branch }) : "") });
      }
    });
  };
  try {
    // what the earlier attempt left uncommitted belongs to its work as well
    if (earlier?.branch && isManagedWorktree(earlier.workdir)) await commitWorkerChanges(earlier.workdir, `#${task.id}: ${task.title.slice(0, 200)}`).catch(() => null);
    const { workdir, branch, base, resumed } = await prepareWorkdir(s0, task, runId, label, earlier?.branch);
    const inPlace = !!earlier && !earlier.branch && earlier.workdir === workdir; // no worktree: the work is in the project folder itself
    const extra = [
      rework ? reworkNote(rework, !!resumed || inPlace) : "",
      failedCheck ? gateRetryNote(failedCheck.gate!, !!resumed) : ""
    ].filter(Boolean).join("\n\n");
    await write(label, "worker", st => { st.runs.update(runId, { workdir, ...(branch ? { branch } : {}), ...(base ? { baseCommit: base } : {}) }); });
    const { inline: skills, index } = await loadWorkerSkills(s0, task, route.level, undefined, profile?.skills);
    const proj = s0.projects[task.project ?? ""];
    const ctx7 = s0.settings.context7 ? await prepareContext7Files() : undefined;
    const team = task.team ? s0.teams[task.team] : undefined;
    const dirs: string[] = proj && proj.path !== workdir ? [proj.path] : [];
    // sandbox mounts: --add-dir folders are not writable from the sandboxed terminal unless a write_file rule says so
    const sbxRules: string[] = proj && proj.path !== workdir ? [`write_file(${path.join(proj.path, ".git")})`] : [];
    const bridges: BridgeCtx[] = [];
    if (team) {
      for (const peer of peersOf(s0, team.name)) {
        const v = await readBridge(team.name, peer);
        const peerProj = s0.projects[s0.teams[peer]?.project ?? ""];
        const peerPath = peerProj && peerProj.path !== proj?.path ? peerProj.path : undefined;
        bridges.push({ peer, dir: v.dir, owner: bridgeOwner(s0, team.name, peer), api: v.api, channel: v.channel, ...(peerPath ? { peerPath } : {}) });
        chanBefore.push({ peer, size: v.channelSize });
        dirs.push(v.dir); sbxRules.push(`write_file(${v.dir})`); if (peerPath) { dirs.push(peerPath); sbxRules.push(`read_file(${peerPath})`); }
      }
    }
    if (index.length) { dirs.push(skillDir()); sbxRules.push(`read_file(${skillDir()})`); }
    const tc: WorkerTeamCtx | undefined = profile || team || index.length ? { ...(profile ? { profile } : {}), ...(team ? { team } : {}), index, skillsDir: skillDir(), bridges } : undefined;
    // agy in sandbox mode: neutral cwd + write_file/read_file rules instead of --add-dir (see sandbox.ts for why)
    const sbxAgy = route.engine === "agy" && permission === "sandbox";
    if (sbxAgy) { sbxRules.unshift(`write_file(${workdir})`); if (proj && proj.path !== workdir) sbxRules.push(`read_file(${proj.path})`); }
    const agySettings = route.engine === "agy"
      ? await prepareAgySettings({ worker: true, sandbox: sbxAgy, context7: !!ctx7, full: permission === "full", extra: [...(s0.settings.sandboxAllow ?? []), ...sbxRules] })
      : undefined;
    const runCwd = sbxAgy ? await neutralCwd() : workdir;
    const engineLabel = getEngine(route.engine)?.label ?? route.engine;
    // engines with their own sandbox run any command inside it; the others get the user's list of allowed commands
    const commands = permission === "sandbox" && !getEngine(route.engine)?.permissions.includes("sandbox") ? s0.settings.workerCommands ?? [] : [];
    sp = spawnEngine(route.engine, {
      model: route.model,
      prompt: workerPrompt(label, task, workdir, skills, extra, proj?.conventions, s0.settings.language, !!ctx7, tc, sbxAgy, s0.notes, commands, s0.memory),
      cwd: runCwd,
      permission,
      addDirs: sbxAgy ? [] : [...new Set(dirs)],
      workerCommands: commands,
      ctx7,
      agySettings,
      env: collabEnv({ role: "worker", agent: label })
    });
    const handle: Handle = { child: sp.child, kind: "worker", taskId, stopped: false };
    handles.set(runId, handle);
    setPhase(runId, "run");
    sp.child.stdout?.on("data", () => touchOutput(runId));
    sp.child.stderr?.on("data", () => touchOutput(runId));
    flush = liveFlush(label, runId, { get child() { return handle.child; }, read: readOut });
    const timer = setTimeout(() => { handle.timedOut = true; killTree(sp!.child); }, (RUN_TIMEOUT_S + 30) * 1000);
    let startError = false;
    sp.child.on("error", e => {
      clearTimeout(timer);
      startError = true; // "close" follows a failed start: it must not finish the run a second way
      void (async () => {
        if (await tryMissing().catch(() => false)) return;
        await finish("error", t("dispatch.startFailed", { engine: engineLabel, error: e.message }), "blocked");
      })();
    });
    /** Quota/login failure with a usable fallback: the run does not count as an attempt and the task goes back to todo for the fallback. */
    const tryFailover = async (out: string, summary: string, kind = classifyFailure(out)): Promise<boolean> => {
      const plan = planFailover(route, out, s0.settings, await knownModels().catch(() => ({})), Date.now(), kind);
      if (!plan) return false;
      const nextLabel = getEngine(plan.next.engine)?.label ?? plan.next.engine;
      await finish("error", t("dispatch.worker.failover", { engine: engineLabel, model: route.model, kind: failKindLabel(plan.kind), level: route.level, nextEngine: nextLabel, nextModel: plan.next.model, summary }), "todo", branch, true);
      return true;
    };
    /** The engine is not installed: use the level's fallback, or stop with a message that says what to do. */
    const tryMissing = async (): Promise<boolean> => {
      if ((await engineStatus(route.engine, true)).state !== "missing") return false;
      const text = t("dispatch.worker.engineMissing", { engine: engineLabel, level: route.level });
      if (!(await tryFailover("", text, "missing"))) await finish("error", text, "blocked", branch, true);
      return true;
    };
    /** The project's automatic checks. undefined = none; null = stopped by the user. */
    const check = async (committed: boolean): Promise<RunGate | null | undefined> => {
      const cfg = (await read(st => st.projects.get(task.project ?? "")))?.gate; // read now: the user may have changed it meanwhile
      if (!gateActive(cfg)) return undefined;
      setPhase(runId, "check");
      const tidy = committed && (await isCleanWorktree(workdir));
      const result = await runGate(workdir, cfg.commands, {
        onChild: child => { handle.child = child; if (handle.stopped) killTree(child); },
        onOutput: text => { touchOutput(runId); gateOut = (gateOut + text).slice(-OUTPUT_CAP); },
        onProgress: g => { void write(label, "worker", st => { if (!finished) st.runs.update(runId, { gate: g }); }).catch(() => undefined); },
        stopped: () => handle.stopped
      });
      if (tidy) await resetWorktree(workdir);
      return result;
    };
    sp.child.on("close", code => {
      clearTimeout(timer);
      if (startError) return;
      if (handle.stopped) return void finish("error", t("dispatch.worker.stopped"), "todo", branch, true);
      const out = (sp!.outcome?.() ?? sp!.read()).trim();
      const summary = out.slice(-1500) || t("dispatch.worker.noOutput");
      if (handle.timedOut) return void finish("error", `${timeoutText(RUN_TIMEOUT_S + 30)} (${engineLabel}: ${route.model})\n${summary}`, "retry", branch);
      if (code === 0 && /headless mode cannot prompt for/i.test(out)) {
        void finish("error", t("dispatch.worker.permissionPrompt", { permission, summary }), "blocked", branch);
      } else if (code === 0) {
        clearExhausted(route);
        const empty = out ? "" : "\n" + t("dispatch.worker.emptyOutput");
        void (async () => {
          // workers are not told to commit: commit what they left on the task branch before the task goes to review
          const commit = branch ? await commitWorkerChanges(workdir, `#${task.id}: ${task.title.slice(0, 200)}`).catch(e => ({ error: (e as Error).message })) : null;
          const commitNote = !commit ? "" : "sha" in commit ? "\n" + t("dispatch.worker.committed", { sha: commit.sha }) : "\n" + t("dispatch.worker.commitFailed", { error: commit.error });
          const result = await check(!!branch && !(commit && "error" in commit));
          if (result === null) return finish("error", t("dispatch.worker.stopped"), "todo", branch, true);
          gate = result;
          if (gate?.status === "failed") {
            const why = t(gate.timedOut ? "dispatch.gate.timedOut" : "dispatch.gate.failed", { command: gate.command ?? "" });
            return finish("error", `${why}\n${(gate.output ?? "").slice(-1500)}\n\n${summary}${commitNote}`, "retry", branch);
          }
          const gateNote = !gate ? "" : "\n" + (gate.status === "passed"
            ? t("dispatch.gate.passed", { commands: gate.steps.filter(s => s.ok).map(s => `${s.command} (${Math.round(s.ms / 1000)} s)`).join(", ") })
            : t("dispatch.gate.error", { command: gate.command ?? "", output: (gate.output ?? "").slice(-800) }));
          await finish("ok", `${t("dispatch.worker.done", { engine: engineLabel, model: route.model, why: route.why })}\n${summary}${empty}${commitNote}${gateNote}`, "review", branch);
        })().catch(e => finish("error", t("dispatch.prepError", { error: (e as Error).message }), "blocked", branch));
      } else {
        void (async () => {
          if (await tryFailover(out, summary).catch(() => false)) return;
          if (classifyFailure(out) === null && await tryMissing().catch(() => false)) return; // e.g. a Windows .cmd shim: the shell starts, the tool is not there
          const hint = /login|log in|sign in|auth|quota|429|rate limit|permission/i.test(out) ? "\n" + t("dispatch.worker.loginHint", { engine: engineLabel }) : "";
          // quota/login without a fallback, or a refused permission: retrying the same route cannot help → blocked at once
          const fatal = classifyFailure(out) !== null || PERMISSION_RE.test(out.slice(-3000));
          await finish("error", `${t("dispatch.worker.exitCode", { code: String(code), engine: engineLabel, model: route.model })}\n${summary}${hint}`, fatal ? "blocked" : "retry", branch);
        })();
      }
    });
  } catch (e) {
    await finish("error", t("dispatch.prepError", { error: (e as Error).message }), "blocked");
  }
}

const depsDone = (s: Pick<State, "tasks">, t: Task) => (t.dependsOn ?? []).every(id => { const d = s.tasks.find(x => x.id === id); return !d || d.status === "done"; });

/** Claim up to `slots` eligible tasks atomically and start them. */
export async function startWorkers(slots: number) {
  const known = await knownModels();
  for (let i = 0; i < slots; i++) {
    const claimed = await write("dispatcher", "system", st => {
      const tasks = st.tasks.list();
      const attempts = (tk: Task) => st.runs.attempts(tk.id, tk.attemptsSince ?? 0);
      for (const tk of tasks) { // a task that failed review/ran 3 times stops here instead of burning more quota
        if (tk.status === "todo" && attempts(tk) >= MAX_ATTEMPTS) {
          const now = new Date().toISOString();
          st.tasks.update(tk.id, { status: "blocked", updatedAt: now });
          st.tasks.addLog(tk.id, { by: "dispatcher", at: now, note: t("dispatch.worker.gaveUp", { max: MAX_ATTEMPTS }) });
          tk.status = "blocked";
        }
      }
      const view = { tasks, teams: st.teams.all() };
      const projects = st.projects.all();
      // team order ignores held work (it may never finish); dependsOn keeps seeing it as unfinished
      const teamView = { ...view, tasks: tasks.filter(x => !onHold(projects, x.project)) };
      const budgets = budgetStates(st);
      const pick = tasks
        .filter(t => t.status === "todo" && !onHold(projects, t.project) && !overBudget(budgets, t.project) && !t.needsApproval && depsDone(view, t) && teamWaiting(teamView, t).length === 0)
        .sort((a, b) => (PRIORITY_RANK[a.priority ?? "medium"]! - PRIORITY_RANK[b.priority ?? "medium"]!) || a.id - b.id)[0];
      if (!pick) return null;
      const route = routeTask(pick, st.settings.get(), known, Date.now(), view.teams);
      const label = workerLabel(route);
      const now = new Date().toISOString();
      st.tasks.update(pick.id, { assignee: label, status: "in_progress", updatedAt: now });
      const engineLabel = getEngine(route.engine)?.label ?? route.engine;
      st.tasks.addLog(pick.id, { by: label, at: now, note: t("dispatch.worker.started", { level: route.level, engine: engineLabel, model: route.model, why: route.why }) });
      const run = st.runs.insert({
        taskId: pick.id, agent: label, model: `${route.engine}:${route.model}`, engine: route.engine, kind: "worker",
        ...(pick.project ? { project: pick.project } : {}), startedAt: now, status: "running", workdir: "", output: ""
      });
      return { taskId: pick.id, runId: run.id, route, label };
    });
    if (!claimed) return;
    void executeWorker(claimed.taskId, claimed.runId, claimed.route, claimed.label);
  }
}
