/**
 * Workers: claim the next eligible todo task, prepare its working folder (project folder or a fresh git worktree), run the engine
 * headlessly and move the task on (review / todo for a retry or a fallback / blocked). After a successful run in a worktree, what the
 * worker left uncommitted is committed onto the task branch (commitWorkerChanges) so the merge check can verify it.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type State, type Task } from "../store.js";
import { addMessage } from "../chat.js";
import { read, write } from "../db/tx.js";
import { knownModels, type Route } from "../models.js";
import { classifyFailure, clearExhausted, failKindLabel, planFailover, routeTask } from "../failover.js";
import { RUN_TIMEOUT_S, getEngine, type Spawned } from "../engines/index.js";
import { workerPrompt, type BridgeCtx, type WorkerTeamCtx } from "../prompts.js";
import { loadWorkerSkills, skillDir } from "../skills.js";
import { peersOf, bridgeOwner, readBridge, channelSince, teamWaiting } from "../teams.js";
import { prepareContext7Files } from "../context7.js";
import { prepareAgySettings, neutralCwd } from "../sandbox.js";
import { killTree } from "../proctree.js";
import { commitWorkerChanges } from "../worktrees.js";
import { MAX_ATTEMPTS, PERMISSION_RE, PRIORITY_RANK, collabEnv, git, liveFlush, timeoutText, workerLabel } from "./common.js";
import { spawnEngine } from "./spawn.js";
import { handles, type Handle } from "./state.js";

async function prepareWorkdir(s: Pick<State, "projects" | "settings">, task: Task, runId: number, label: string): Promise<{ workdir: string; branch?: string; base?: string }> {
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
    const baseCommit = (await git(proj.path, ["rev-parse", "HEAD"])).trim();
    await git(proj.path, ["worktree", "add", "-b", branch, dir]);
    return { workdir: dir, branch, base: baseCommit };
  }
  return { workdir: proj.path };
}

async function executeWorker(taskId: number, runId: number, route: Route, label: string) {
  const s0 = await read(st => ({
    task: st.tasks.get(taskId),
    settings: st.settings.get(),
    projects: st.projects.all(),
    teams: st.teams.all(),
    skills: st.skills.all(),
    notes: st.notes.all()
  }));
  if (!s0.task) { // deleted between the claim and the start
    await write(label, "worker", st => { st.runs.update(runId, { status: "error", endedAt: new Date().toISOString(), output: "Görev silindi; çalıştırma başlatılmadı.", stopped: true }); }).catch(() => undefined);
    return;
  }
  const task = s0.task;
  let finished = false;
  let flush: NodeJS.Timeout | undefined;
  let sp: Spawned | undefined;
  const chanBefore: { peer: string; size: number }[] = []; // CHANNEL.md sizes when the worker started, to announce what it wrote
  /** taskStatus "retry": a failed attempt that may be retried → todo, or blocked once MAX_ATTEMPTS attempts have failed. */
  const finish = async (status: "ok" | "error", note: string, taskStatus: "review" | "blocked" | "todo" | "retry", branch?: string, stopped?: boolean) => {
    if (finished) return;
    finished = true;
    if (flush) clearInterval(flush);
    const orphan = handles.get(runId)?.orphan === true;
    handles.delete(runId);
    const out = sp?.read() ?? "";
    for (const c of chanBefore) { // team messages the worker appended → show them in the dashboard feed
      const added = await channelSince(task.team ?? "", c.peer, c.size).catch(() => "");
      if (added) await write("dispatcher", "system", st => { addMessage(st, { from: "dispatcher", to: "all", text: `Takım yazışması (${task.team} ↔ ${c.peer}):\n${added.slice(0, 700)}`, ...(task.project ? { project: task.project } : {}) }); }).catch(() => undefined);
    }
    await write(label, "worker", st => {
      const now = new Date().toISOString();
      st.runs.update(runId, { status, endedAt: now, output: out, pid: undefined, ...(stopped ? { stopped: true } : {}) });
      const t = orphan ? undefined : st.tasks.get(taskId);
      if (t) {
        let next: "review" | "blocked" | "todo" = taskStatus === "retry" ? "todo" : taskStatus;
        let tail = "";
        if (taskStatus === "retry") {
          const n = st.runs.attempts(taskId, t.attemptsSince ?? 0); // includes this run
          if (n >= MAX_ATTEMPTS) { next = "blocked"; tail = `\n${MAX_ATTEMPTS} deneme sonuçsuz kaldı; otomatik çalıştırma durdu. Görevi/açıklamayı elle gözden geçirin.`; }
          else tail = `\nDeneme ${n}/${MAX_ATTEMPTS}; görev yeniden denenecek.`;
        }
        st.tasks.update(taskId, { status: next, updatedAt: now, ...(next === "todo" ? { assignee: null } : {}) });
        st.tasks.addLog(taskId, { by: label, at: now, note: note + tail + (branch ? `\n(git dalı: ${branch})` : "") });
      }
    });
  };
  try {
    const { workdir, branch, base } = await prepareWorkdir(s0, task, runId, label);
    await write(label, "worker", st => { st.runs.update(runId, { workdir, ...(branch ? { branch } : {}), ...(base ? { baseCommit: base } : {}) }); });
    const { inline: skills, index } = await loadWorkerSkills(s0, task, route.level);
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
    const tc: WorkerTeamCtx | undefined = team || index.length ? { ...(team ? { team } : {}), index, skillsDir: skillDir(), bridges } : undefined;
    // agy in sandbox mode: neutral cwd + write_file/read_file rules instead of --add-dir (see sandbox.ts for why)
    const sbxAgy = route.engine === "agy" && s0.settings.permission === "sandbox";
    if (sbxAgy) { sbxRules.unshift(`write_file(${workdir})`); if (proj && proj.path !== workdir) sbxRules.push(`read_file(${proj.path})`); }
    const agySettings = route.engine === "agy"
      ? await prepareAgySettings({ worker: true, sandbox: sbxAgy, context7: !!ctx7, full: s0.settings.permission === "full", extra: [...(s0.settings.sandboxAllow ?? []), ...sbxRules] })
      : undefined;
    const runCwd = sbxAgy ? await neutralCwd() : workdir;
    const engineLabel = getEngine(route.engine)?.label ?? route.engine;
    sp = spawnEngine(route.engine, {
      model: route.model,
      prompt: workerPrompt(label, task, workdir, skills, "", proj?.conventions, s0.settings.language, !!ctx7, tc, sbxAgy, s0.notes),
      cwd: runCwd,
      permission: s0.settings.permission,
      addDirs: sbxAgy ? [] : [...new Set(dirs)],
      ctx7,
      agySettings,
      env: collabEnv({ role: "worker", agent: label })
    });
    const handle: Handle = { child: sp.child, kind: "worker", taskId, stopped: false };
    handles.set(runId, handle);
    flush = liveFlush(label, runId, sp);
    const timer = setTimeout(() => { handle.timedOut = true; killTree(sp!.child); }, (RUN_TIMEOUT_S + 30) * 1000);
    sp.child.on("error", e => { clearTimeout(timer); void finish("error", `${engineLabel} başlatılamadı: ${e.message}`, "blocked"); });
    /** Quota/login failure with a usable fallback: the run does not count as an attempt and the task goes back to todo for the fallback. */
    const tryFailover = async (out: string, summary: string): Promise<boolean> => {
      const plan = planFailover(route, out, s0.settings, await knownModels().catch(() => ({})));
      if (!plan) return false;
      const nextLabel = getEngine(plan.next.engine)?.label ?? plan.next.engine;
      await finish("error", `${engineLabel} (${route.model}): ${failKindLabel(plan.kind)}. Seviye ${route.level} yedeğine geçiliyor → ${nextLabel}: ${plan.next.model}. Bu çalışma deneme sayılmaz.\n${summary}`, "todo", branch, true);
      return true;
    };
    sp.child.on("close", code => {
      clearTimeout(timer);
      if (handle.stopped) return void finish("error", "Durduruldu (kullanıcı); kaldığı yerden yeniden denenecek.", "todo", branch, true);
      const out = sp!.read().trim();
      const summary = out.slice(-1500) || "(çıktı yok)";
      if (handle.timedOut) return void finish("error", `${timeoutText(RUN_TIMEOUT_S + 30)} (${engineLabel}: ${route.model})\n${summary}`, "retry", branch);
      if (code === 0 && /headless mode cannot prompt for/i.test(out)) {
        void finish("error", `Bu gorev komut calistirma izni istedi ama izin modu buna izin vermiyor (${s0.settings.permission}). Takim > Izin modu'nu "Korumali alan" yapin ya da gorevi dosya duzenlemeye indirgeyin.\n${summary}`, "blocked", branch);
      } else if (code === 0) {
        clearExhausted(route);
        const empty = out ? "" : "\nUyarı: ajan çıktı vermedi; izin reddedilmiş olabilir. Sonucu inceleyin.";
        void (async () => {
          // workers are not told to commit: commit what they left on the task branch before the task goes to review
          const commit = branch ? await commitWorkerChanges(workdir, `#${task.id}: ${task.title.slice(0, 200)}`).catch(e => ({ error: (e as Error).message })) : null;
          const commitNote = !commit ? "" : "sha" in commit ? `\nDeğişiklikler dala commit edildi (${commit.sha}).` : `\nUyarı: değişiklikler otomatik commit edilemedi: ${commit.error}`;
          await finish("ok", `Tamamlandı (${engineLabel}: ${route.model}, ${route.why}) — inceleme bekliyor.\n${summary}${empty}${commitNote}`, "review", branch);
        })();
      } else {
        void (async () => {
          if (await tryFailover(out, summary).catch(() => false)) return;
          const hint = /login|log in|sign in|auth|quota|429|rate limit|permission/i.test(out) ? `\nİpucu: ${engineLabel} girişi veya kotası sorunlu olabilir; Modeller > Zorluk → ajan'da bu seviyeye başka sağlayıcıdan bir yedek seçin.` : "";
          // quota/login without a fallback, or a refused permission: retrying the same route cannot help → blocked at once
          const fatal = classifyFailure(out) !== null || PERMISSION_RE.test(out.slice(-3000));
          await finish("error", `Çıkış kodu ${code} (${engineLabel}: ${route.model}).\n${summary}${hint}`, fatal ? "blocked" : "retry", branch);
        })();
      }
    });
  } catch (e) {
    await finish("error", `Hazırlık hatası: ${(e as Error).message}`, "blocked");
  }
}

const depsDone = (s: Pick<State, "tasks">, t: Task) => (t.dependsOn ?? []).every(id => { const d = s.tasks.find(x => x.id === id); return !d || d.status === "done"; });

/** Claim up to `slots` eligible tasks atomically and start them. */
export async function startWorkers(slots: number) {
  const known = await knownModels();
  for (let i = 0; i < slots; i++) {
    const claimed = await write("dispatcher", "system", st => {
      const tasks = st.tasks.list();
      const attempts = (t: Task) => st.runs.attempts(t.id, t.attemptsSince ?? 0);
      for (const t of tasks) { // a task that failed review/ran 3 times stops here instead of burning more quota
        if (t.status === "todo" && attempts(t) >= MAX_ATTEMPTS) {
          const now = new Date().toISOString();
          st.tasks.update(t.id, { status: "blocked", updatedAt: now });
          st.tasks.addLog(t.id, { by: "dispatcher", at: now, note: `${MAX_ATTEMPTS} deneme sonuçsuz kaldı; otomatik çalıştırma durdu. Görevi/açıklamayı elle gözden geçirin.` });
          t.status = "blocked";
        }
      }
      const view = { tasks, teams: st.teams.all() };
      const pick = tasks
        .filter(t => t.status === "todo" && !t.needsApproval && depsDone(view, t) && teamWaiting(view, t).length === 0)
        .sort((a, b) => (PRIORITY_RANK[a.priority ?? "medium"]! - PRIORITY_RANK[b.priority ?? "medium"]!) || a.id - b.id)[0];
      if (!pick) return null;
      const route = routeTask(pick, st.settings.get(), known);
      const label = workerLabel(route);
      const now = new Date().toISOString();
      st.tasks.update(pick.id, { assignee: label, status: "in_progress", updatedAt: now });
      const engineLabel = getEngine(route.engine)?.label ?? route.engine;
      st.tasks.addLog(pick.id, { by: label, at: now, note: `Başladı (seviye ${route.level} → ${engineLabel}: ${route.model} — ${route.why})` });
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
