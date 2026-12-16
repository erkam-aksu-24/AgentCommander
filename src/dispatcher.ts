/**
 * Dispatcher (runs inside the dashboard process).
 *  - Workers: while fewer than settings.parallel runs are active, takes the next todo task whose dependencies are done, picks engine+model
 *    from the team table (task.model > team[task.level]), and runs it headlessly in the project folder or a fresh git worktree:
 *      agy    --model <id> --mode accept-edits --print-timeout 900s -p "<prompt>"
 *      claude -p "<prompt>" --model <alias> [--effort <level>] --permission-mode acceptEdits --no-session-persistence   ("opus-high" -> --model opus --effort high)
 *    Result → task `review`. A failed run (non-zero exit, timeout) goes back to `todo` until MAX_ATTEMPTS attempts have failed, then
 *    `blocked`; failures a retry cannot fix (refused permission, quota/login without a fallback, start errors) are `blocked` at once.
 *    Worktrees of finished runs are removed and done tasks' merges verified by worktrees.ts.
 *  - Manager: settings.manager's engine (headless, with the collab MCP server attached; see managerRoute) plans a project on request (startPlan) and, when settings.autoReview
 *    is on, reviews tasks that reach `review`. One manager run at a time.
 * No shell is used: arguments go straight to the executables.
 */
import { execFile, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COLLAB_DIR, type Engine, type Message, type Permission, type Project, type Run, type Settings, type State, type Task } from "./store.js";
import { APP_DIR, addMessage, chatContext, memoryKey, messagesFor, setChatFrom } from "./chat.js";
import type { Store } from "./db/api.js";
import { read, write } from "./db/tx.js";
import { knownModels, type Route } from "./models.js";
import { classifyFailure, clearExhausted, failKindLabel, planFailover, routeTask } from "./failover.js";
import { RUN_TIMEOUT_S, getEngine, type McpServer, type RunRequest, type Spawned } from "./engines/index.js";
import { planPrompt, reviewPrompt, workerPrompt, chatPrompt, triagePrompt, interviewPrompt, invokedSkillsBlock, figmaBlock, skillFolderBlock, type BridgeCtx, type WorkerTeamCtx } from "./prompts.js";
import { INTERVIEW_SCHEMA, MAX_TURNS, readManagerJson, skillCatalog, validateTurn } from "./interview.js";
import { loadWorkerSkills, loadSkillsForManager, migrateLegacySkills, skillDir, readSkillContent } from "./skills.js";
import { peersOf, bridgeOwner, readBridge, channelSince, teamWaiting } from "./teams.js";
import { prepareContext7Files, context7Server, type Ctx7Files } from "./context7.js";
import { prepareAgySettings, neutralCwd } from "./sandbox.js";
import { killStaleRun, killTree } from "./proctree.js";
import { abortCollabMerge, pruneWorktrees, sweepWorktrees } from "./worktrees.js";

const MAX_ATTEMPTS = 3;
const MANAGER_TIMEOUT_S = 1500;
const INTERVIEW_TIMEOUT_S = 300;
const INTERVIEW_DRAFT_TIMEOUT_S = 600;
/** A worker that failed because a permission was refused: retrying the same run cannot help. */
const PERMISSION_RE = /permission denied|EACCES|headless mode cannot prompt for|not allowed by (the )?permission/i;
/** Turkish failure note of a run killed by its timeout (distinct from an ordinary non-zero exit). */
const timeoutText = (seconds: number) => `Zaman aşımı: çalıştırma ${Math.round(seconds / 60)} dakika içinde bitmedi ve durduruldu.`;
const INDEX_JS = fileURLToPath(new URL("./index.js", import.meta.url));
const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

interface Handle { child: ChildProcess; kind: NonNullable<Run["kind"]>; taskId: number; stopped: boolean; /** The user changed the task's status while this run was alive: stop it and leave the task alone. */ orphan?: boolean; /** Killed by the run timeout (not by the user). */ timedOut?: boolean }
const handles = new Map<number, Handle>(); // by run id
const reviewAttempts = new Map<number, number>(); // task id → automatic reviews that left it in `review`
let managerBackoffUntil = 0;
let managerStarting = 0;
export function resetManagerBackoffForTest() { managerBackoffUntil = 0; }

export const isRunning = (runId: number) => handles.has(runId);
export const managerActive = () => managerStarting > 0 || [...handles.values()].some(h => h.kind !== "worker");
/**
 * Takes the single manager slot synchronously (before any await), so two starters (HTTP plan, interview, review/chat/triage ticks)
 * cannot both pass the managerActive() check. Returns an idempotent release, or null when the manager is busy. runManager releases
 * the slot once the process is registered in `handles` (which keeps managerActive() true) or when the start fails.
 * `force` is only for a run chained from a finishing manager run (its handle still counts as active).
 */
function takeManagerSlot(force = false): (() => void) | null {
  if (!force && managerActive()) return null;
  managerStarting++;
  let held = true;
  return () => { if (held) { held = false; managerStarting--; } };
}

/**
 * Runs a manager starter while holding the manager slot. `fn` calls `handOff()` when it passes the slot on to a run (runManager
 * releases it from then on); on every other path (early return, throw) the slot is released here.
 */
async function withManagerSlot<T>(busy: () => T, fn: (handOff: () => () => void) => Promise<T>): Promise<T> {
  const release = takeManagerSlot();
  if (!release) return busy();
  let handed = false;
  try { return await fn(() => { handed = true; return release; }); }
  finally { if (!handed) release(); }
}
export const activeRunCount = () => handles.size;
/** Set while no panel is open: running jobs finish, but nothing new is started. */
let holdNewWork = false;
export function setHoldNewWork(hold: boolean) { holdNewWork = hold; }

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile("git", args, { cwd, windowsHide: true }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))));
}

/** Stops every live worker run of a task without touching the task afterwards (the user moved the task elsewhere, e.g. reopened it). */
export function abandonTaskRuns(taskId: number): number {
  let n = 0;
  for (const h of handles.values()) if (h.kind === "worker" && h.taskId === taskId) { h.stopped = true; h.orphan = true; killTree(h.child); n++; }
  return n;
}

export function stopRun(runId: number, sync = false): boolean {
  const h = handles.get(runId);
  if (!h) return false;
  h.stopped = true;
  killTree(h.child, { sync });
  return true;
}

/** Last chat messages the human operator addressed to the manager (or everyone): standing instructions for manager runs. */
function humanNotes(st: Store, project?: string | null): string[] {
  const humans = new Set(Object.entries(st.agents.all()).filter(([, a]) => a.role === "human").map(([n]) => n));
  const pool = project
    ? [...chatContext(st, null).messages, ...chatContext(st, project).messages].sort((a, b) => a.id - b.id)
    : chatContext(st, null).messages;
  return pool.filter(m => humans.has(m.from) && (m.to === "manager" || m.to === "all")).slice(-8)
    .map(m => `[${m.at.slice(0, 16).replace("T", " ")}] ${m.text.slice(0, 600)}`);
}

const memoryNote = (st: Store, project?: string | null) =>
  (st.notes.get(memoryKey(project ?? null))?.content ?? "").slice(0, 4000);

export const workerLabel = (r: Pick<Route, "engine" | "model">) => {
  const s = (r.engine === "agy" ? r.model : `${r.engine}-${r.model}`).replace(/[/~#:]/g, "-");
  return s.length > 48 ? `${s.slice(0, 40)}-${createHash("sha1").update(s).digest("hex").slice(0, 6)}` : s;
};

/** Per-run collab environment variables passed to every engine run and to the collab MCP server config. */
export function collabEnv(o: { role: "worker" | "manager"; agent: string; project?: string; chat?: boolean; run?: string }): Record<string, string> {
  return {
    COLLAB_DIR,
    AGENT_NAME: o.agent,
    ROLE: o.role,
    ...(o.project ? { COLLAB_PROJECT: o.project } : {}),
    ...(o.chat ? { COLLAB_CHAT: "1" } : {}),
    ...(o.run ? { COLLAB_RUN: o.run } : {}) // manager run kind: only plan/chat runs (started by the user) create tasks without approval in full mode
  };
}

/** Returns an actionable Turkish error if `engine` requires global manager MCP setup and it is not ready; null otherwise. */
export async function managerSetupError(engine: string): Promise<string | null> {
  const adapter = getEngine(engine);
  if (!adapter?.managerSetup) return null;
  const st = await adapter.managerSetup.status(INDEX_JS);
  return st.state === "ok" ? null : `${adapter.label} üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla.`;
}

/** Terminal note appended to sandboxed agy manager prompts, listing writable absolute paths. */
export function managerSandboxNote(dirs: string[]): string {
  const abs = [...new Set(dirs.filter(Boolean).map(d => path.resolve(d)))];
  const list = abs.length ? ` Writable directories: ${abs.join(", ")}.` : "";
  return `Terminal note: your terminal starts in a neutral read-only folder (not the project folder) and every command starts fresh (cd does not persist). Always use absolute paths inside the writable directories (including for file writes such as ROADMAP.md or REPORT.md): for example git -C <dir> status, git -C <dir> merge --no-ff <branch>, or chain in ONE command: Set-Location <dir>; npm test.${list} Never try to write outside these directories.`;
}

// ------------------------------------------------------------------ process plumbing ----

type ManagerOpts = { mcpConfig: string; servers?: Record<string, McpServer>; addDirs: string[]; readDirs?: string[]; commands: string[]; context7?: boolean; figma?: boolean };

function buildRunRequest(
  model: string, prompt: string, cwd: string, permission: Permission,
  manager?: ManagerOpts, addDirs: string[] = [], ctx7?: Ctx7Files, agySettings?: string,
  interview?: { schema: string }, env?: Record<string, string>
): RunRequest {
  if (interview) {
    return {
      kind: "interview", model, prompt, cwd, permission, addDirs: [], schema: interview.schema,
      ...(agySettings ? { agySettings } : {}),
      ...(env ? { env } : {})
    };
  }
  if (manager) {
    return {
      kind: "manager", model, prompt, cwd, permission, addDirs: manager.addDirs,
      mcp: {
        configFile: manager.mcpConfig, servers: manager.servers ?? {},
        allowTools: ["mcp__collab", ...(manager.context7 ? ["mcp__context7"] : []), ...(manager.figma ? [FIGMA_TOOLS] : [])]
      },
      managerCommands: manager.commands,
      ...(manager.readDirs?.length ? { readDirs: manager.readDirs } : {}),
      ...(agySettings ? { agySettings } : {}),
      ...(env ? { env } : {})
    };
  }
  return { kind: "worker", model, prompt, cwd, permission, addDirs, ctx7, agySettings, ...(env ? { env } : {}) };
}

/**
 * Builds CLI arguments (and stdin payload for interview runs) without spawning a process.
 * Test-only: scripts/engines-smoke.ts checks the claude/agy golden file through it; runs go through spawnEngine.
 */
export function engineArgs(
  r: { engine: Engine; model: string }, prompt: string, permission: Permission,
  manager?: ManagerOpts, addDirs: string[] = [], ctx7?: Ctx7Files, agySettings?: string,
  interview?: { schema: string }
): { args: string[]; stdin?: string } {
  const { args, stdin } = getEngine(r.engine)!.buildArgs(buildRunRequest(r.model, prompt, "", permission, manager, addDirs, ctx7, agySettings, interview));
  return stdin !== undefined ? { args, stdin } : { args };
}

function spawnEngine(
  r: { engine: Engine; model: string }, prompt: string, cwd: string, permission: Permission,
  manager?: ManagerOpts, addDirs: string[] = [], ctx7?: Ctx7Files, agySettings?: string,
  interview?: { schema: string }, env?: Record<string, string>
): Spawned {
  const engine = getEngine(r.engine);
  if (!engine) throw new Error(`Bilinmeyen motor: ${r.engine}`);
  return engine.run(buildRunRequest(r.model, prompt, cwd, permission, manager, addDirs, ctx7, agySettings, interview, env));
}

/** Periodically copies the process output into the run record so the dashboard can show it live. */
function liveFlush(actor: string, runId: number, sp: Spawned): NodeJS.Timeout {
  let last = "";
  // the pid at once (not only when output arrives): startup recovery uses it to end an engine a crashed panel left behind
  if (sp.child.pid) void write(actor, "worker", st => { st.runs.update(runId, { pid: sp.child.pid }); }).catch(() => undefined);
  return setInterval(() => {
    const out = sp.read();
    if (out === last) return;
    last = out;
    void write(actor, "worker", st => { st.runs.update(runId, { output: out, pid: sp.child.pid }); }).catch(() => undefined);
  }, 4000);
}

// Same name and url as the Figma server of Claude Code's "design" plugin, so the stored Figma login is found. Only this server is given; nothing else is opened.
const FIGMA_SERVER = "plugin:design:figma";
const FIGMA_TOOLS = "mcp__plugin_design_figma";
/** Writes the manager's MCP config file (claude's --mcp-config) and returns it with the same servers (for engines without a config file). */
async function writeManagerMcpConfig(withContext7: boolean, withFigma = false, project?: string, chat = false, run?: string): Promise<{ file: string; servers: Record<string, McpServer> }> {
  const file = path.join(COLLAB_DIR, run ? `manager-mcp-${run}.json` : "manager-mcp.json"); // one file per run kind: a review must not pick up a plan's env
  const env = collabEnv({ role: "manager", agent: "manager", project, chat, run });
  const servers: Record<string, McpServer> = { collab: { command: process.execPath, args: [INDEX_JS], env } };
  if (withContext7) servers.context7 = context7Server();
  if (withFigma) servers[FIGMA_SERVER] = { type: "http", url: "https://mcp.figma.com/mcp" };
  const cfg = { mcpServers: servers };
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  await fs.writeFile(file, JSON.stringify(cfg, null, 2));
  return { file, servers };
}

// ------------------------------------------------------------------ workers ----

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
    sp = spawnEngine(route, workerPrompt(label, task, workdir, skills, "", proj?.conventions, s0.settings.language, !!ctx7, tc, sbxAgy, s0.notes), runCwd, s0.settings.permission, undefined, sbxAgy ? [] : [...new Set(dirs)], ctx7, agySettings, undefined, collabEnv({ role: "worker", agent: label }));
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
        void finish("ok", `Tamamlandı (${engineLabel}: ${route.model}, ${route.why}) — inceleme bekliyor.\n${summary}${empty}`, "review", branch);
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
async function startWorkers(slots: number) {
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

// ------------------------------------------------------------------ manager ----

export async function listRequirementFiles(project: Project, inbox: string): Promise<{ path: string; kind: string }[]> {
  const out: { path: string; kind: string }[] = [];
  const add = async (dir: string, kind: string, deep: boolean) => {
    let names: string[] = [];
    try { names = await fs.readdir(dir); } catch { return; }
    for (const n of names.sort()) {
      const full = path.join(dir, n);
      if (/\.(md|markdown|txt|pdf)$/i.test(n)) { try { if ((await fs.stat(full)).isFile()) out.push({ path: full, kind }); } catch { /* skip */ } }
      else if (deep && /^(docs?|requirements?|spec|specs|gereksinim\w*)$/i.test(n)) await add(full, kind, false);
    }
  };
  await add(inbox, "uploaded in the app", false);
  await add(project.path, "in the project folder", true);
  return out.slice(0, 60);
}

export const inboxDir = (project: string) => path.join(COLLAB_DIR, "projects", project.replace(/[^\w.-]/g, "_"), "inbox");

async function runManager(
  kind: Exclude<NonNullable<Run["kind"]>, "worker">,
  runId: number,
  engine: Engine,
  /** The manager slot taken by the caller (takeManagerSlot); released here once the process is registered or the start failed. */
  release: () => void,
  spawnFn: () => Promise<Spawned> | Spawned,
  onDone: (ok: boolean, out: string, stopped: boolean) => Promise<void>,
  backoff = true,
  timeoutS = MANAGER_TIMEOUT_S
) {
  const label = getEngine(engine)?.label ?? engine;
  let finished = false;
  let sp: Spawned | undefined;
  let flush: NodeJS.Timeout | undefined;
  const clearStarting = release;
  const finish = async (ok: boolean, note: string, stopped = false) => {
    if (finished) return;
    finished = true;
    try {
      if (flush) clearInterval(flush);
      const out = sp?.read() ?? "";
      const textOut = out.trim() ? out : note;
      const parsedOut = ok && sp ? (await sp.result().catch(() => null)) ?? out : textOut;
      await write("manager", "manager", st => {
        st.runs.update(runId, { status: ok ? "ok" : "error", endedAt: new Date().toISOString(), output: textOut, pid: undefined, ...(stopped ? { stopped: true } : {}) });
      });
      if (!ok && backoff) managerBackoffUntil = Date.now() + 3 * 60_000;
      await onDone(ok, parsedOut, stopped).catch(() => undefined);
    } finally {
      clearStarting();
      handles.delete(runId);
    }
  };
  try {
    const res = spawnFn();
    sp = res instanceof Promise ? await res : res;
    const handle: Handle = { child: sp.child, kind, taskId: 0, stopped: false };
    handles.set(runId, handle);
    clearStarting();
    flush = liveFlush("manager", runId, sp);
    const timer = setTimeout(() => { handle.timedOut = true; killTree(sp!.child); }, timeoutS * 1000);
    sp.child.on("error", e => { clearTimeout(timer); void finish(false, `${label} başlatılamadı: ${e.message}`); });
    sp.child.on("close", code => {
      clearTimeout(timer);
      if (handle.stopped) return void finish(false, "Durduruldu (kullanıcı).", true);
      if (handle.timedOut) return void finish(false, `${timeoutText(timeoutS)}\n${sp!.read().slice(-800)}`);
      void finish(code === 0, code === 0 ? "" : `Çıkış kodu ${code}.\n${sp!.read().slice(-800)}`);
    });
  } catch (e) {
    await finish(false, `Hazırlık hatası: ${(e as Error).message}`);
  }
}

/** The manager's engine and model; throws when that engine is not registered or cannot manage. */
export function managerRoute(settings: Pick<Settings, "manager">): { engine: Engine; model: string } {
  const { engine, model } = settings.manager;
  if (!getEngine(engine)?.canManage) throw new Error(`Üst ajan motoru kullanılamıyor: ${engine}`);
  return { engine, model };
}

/** Run record fields of a manager run: model "<engine>:<model>" and the engine. */
const managerRunTag = (manager: Settings["manager"]) => ({ model: `${manager.engine}:${manager.model}`, engine: manager.engine });

async function executeManager(
  kind: "plan" | "review" | "chat" | "triage", prompt: string, runId: number, cwd: string, addDirs: string[], manager: Settings["manager"], commands: string[],
  onDone: (ok: boolean, out: string) => Promise<void>, project: string | undefined, release: () => void
) {
  await runManager(kind, runId, manager.engine, release, async () => {
    const route = managerRoute({ manager });
    const setupErr = await managerSetupError(route.engine);
    if (setupErr) throw new Error(setupErr);
    const cfg = await read(st => st.settings.get());
    const useCtx7 = cfg.context7 && getEngine(route.engine)!.mcp, useFigma = cfg.managerFigma === true && getEngine(route.engine)?.figma === true;
    const env = collabEnv({ role: "manager", agent: "manager", project, chat: kind === "chat", run: kind });
    const mcp = await writeManagerMcpConfig(useCtx7, useFigma, project, kind === "chat", kind);
    if (route.engine === "agy") {
      const full = cfg.permission === "full";
      const dirs = full ? [] : [...new Set([cwd, ...addDirs, path.join(COLLAB_DIR, "worktrees"), COLLAB_DIR].filter(Boolean).map(d => path.resolve(d)))];
      const extra = full ? undefined : [...(cfg.sandboxAllow ?? []), ...dirs.map(d => `write_file(${d})`)];
      const agySettings = await prepareAgySettings({ manager: true, sandbox: !full, context7: useCtx7, extra });
      const runCwd = full ? cwd : await neutralCwd();
      const runPrompt = full ? prompt : `${prompt}\n\n${managerSandboxNote(dirs)}`;
      return spawnEngine(route, runPrompt, runCwd, cfg.permission, { mcpConfig: mcp.file, servers: mcp.servers, addDirs: full ? addDirs : [], commands, context7: useCtx7, figma: useFigma }, [], undefined, agySettings, undefined, env);
    }
    return spawnEngine(route, prompt, cwd, "edits", { mcpConfig: mcp.file, servers: mcp.servers, addDirs, readDirs: [skillDir()], commands, context7: useCtx7, figma: useFigma }, [], undefined, undefined, undefined, env);
  }, (ok, out) => onDone(ok, out));
}

function runInterview(projectName: string, runId: number, manager: Settings["manager"], prompt: string, cwd: string, mustDraft: boolean, isRetry: boolean, release: () => void) {
  const schema = JSON.stringify(INTERVIEW_SCHEMA);
  void runManager("interview", runId, manager.engine, release, async () => {
    const route = managerRoute({ manager });
    const agySettings = route.engine === "agy"
      ? await prepareAgySettings({ sandbox: false, context7: false, interview: true })
      : undefined;
    return spawnEngine(route, prompt, cwd, "edits", undefined, [], undefined, agySettings, { schema }, collabEnv({ role: "manager", agent: "manager" }));
  }, async (ok, out, stopped) => {
    type NextTurn = { runId: number; manager: Settings["manager"]; prompt: string; mustDraft: boolean; isRetry: boolean };
    const next = await write("manager", "manager", (st): NextTurn | null => {
      const p = st.projects.get(projectName);
      const iv = p?.interview;
      if (!p || !iv || iv.runId !== runId) return null; // cancelled, retried or restarted while running
      const now = new Date().toISOString();
      if (stopped) {
        iv.status = "error"; iv.error = "Durduruldu."; delete iv.runId; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      if (!ok) {
        iv.status = "error"; iv.error = "Çalıştırma başarısız: " + out.trim().slice(-300); delete iv.runId; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      const skills = st.skills.all();
      const checked = validateTurn(readManagerJson(out), mustDraft, new Set(Object.keys(skills)));
      if (checked.ok) {
        if (checked.value.kind === "ready") {
          const settings = st.settings.get();
          iv.finishRequested = true;
          const r = st.runs.insert({ taskId: 0, agent: "manager", ...managerRunTag(settings.manager), kind: "interview", project: projectName, startedAt: now, status: "running", workdir: p.path, output: "" });
          iv.status = "thinking"; iv.runId = r.id; delete iv.error; iv.updatedAt = now;
          st.projects.put(projectName, p);
          return { runId: r.id, manager: settings.manager, prompt: interviewPrompt(p, iv, settings, true, undefined, skillCatalog(skills)), mustDraft: true, isRetry: false };
        }
        if (checked.value.kind === "questions") {
          iv.turns.push({ questions: checked.value.questions });
          iv.status = "asking";
        } else {
          iv.draft = checked.value.draft;
          iv.status = "draft";
        }
        delete iv.runId; delete iv.error; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      if (!isRetry) {
        const settings = st.settings.get();
        const r = st.runs.insert({ taskId: 0, agent: "manager", ...managerRunTag(settings.manager), kind: "interview", project: projectName, startedAt: now, status: "running", workdir: p.path, output: "" });
        iv.status = "thinking"; iv.runId = r.id; delete iv.error; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return { runId: r.id, manager: settings.manager, prompt: interviewPrompt(p, iv, settings, mustDraft, checked.reason, mustDraft ? skillCatalog(skills) : ""), mustDraft, isRetry: true };
      }
      iv.status = "error"; iv.error = "Yapay zekanın cevabı anlaşılamadı: " + checked.reason; delete iv.runId; iv.updatedAt = now;
      st.projects.put(projectName, p);
      return null;
    });
    if (next) runInterview(projectName, next.runId, next.manager, next.prompt, cwd, next.mustDraft, next.isRetry, takeManagerSlot(true)!); // chained: this run's handle still counts as active
  }, false, mustDraft ? INTERVIEW_DRAFT_TIMEOUT_S : INTERVIEW_TIMEOUT_S);
}

/** Runs one discovery-interview turn with the manager model (JSON schema, no tools). Caller updates `interview` first. */
export function startInterviewTurn(projectName: string): Promise<{ ok: boolean; error?: string }> {
  return withManagerSlot(() => ({ ok: false, error: "Üst ajan şu an başka bir işte; biraz sonra tekrar deneyin." }), handOff => interviewTurnWithSlot(projectName, handOff));
}

async function interviewTurnWithSlot(projectName: string, handOff: () => () => void): Promise<{ ok: boolean; error?: string }> {
  const proj = await read(st => st.projects.get(projectName));
  if (!proj) return { ok: false, error: "Proje bulunamadı." };
  if (!proj.interview) return { ok: false, error: "Aktif bir konuşma yok." };
  let cwd = COLLAB_DIR;
  try { if ((await fs.stat(proj.path)).isDirectory()) cwd = proj.path; } catch { /* missing */ }
  const started = await write("manager", "manager", st => {
    const p = st.projects.get(projectName);
    const iv = p?.interview;
    if (!p || !iv) return null;
    const settings = st.settings.get();
    const now = new Date().toISOString();
    const r = st.runs.insert({
      taskId: 0, agent: "manager",
      ...managerRunTag(settings.manager), kind: "interview",
      project: projectName, startedAt: now, status: "running", workdir: p.path, output: ""
    });
    iv.status = "thinking"; iv.runId = r.id; delete iv.error; iv.updatedAt = now;
    st.projects.put(projectName, p);
    const mustDraft = iv.finishRequested === true || iv.turns.length >= MAX_TURNS;
    const catalog = mustDraft ? skillCatalog(st.skills.all()) : "";
    return { runId: r.id, manager: settings.manager, mustDraft, prompt: interviewPrompt(p, iv, settings, mustDraft, undefined, catalog) };
  });
  if (!started) return { ok: false, error: "Proje bulunamadı." };
  runInterview(projectName, started.runId, started.manager, started.prompt, cwd, started.mustDraft, false, handOff());
  return { ok: true };
}

/** Manager plans a project: reads requirements, writes .agentcommander/ROADMAP.md, creates leveled tasks. */
export function startPlan(projectName: string): Promise<{ ok: boolean; error?: string }> {
  return withManagerSlot(() => ({ ok: false, error: "Üst ajan şu an başka bir işte; bitmesini bekleyin." }), handOff => planWithSlot(projectName, handOff));
}

async function planWithSlot(projectName: string, handOff: () => () => void): Promise<{ ok: boolean; error?: string }> {
  const s0 = await read(st => {
    const settings = st.settings.get();
    if (settings.paused) return { paused: true as const };
    const project = st.projects.get(projectName);
    if (!project) return { paused: false as const, project: undefined };
    const skills = st.skills.all();
    return {
      paused: false as const,
      project,
      settings,
      before: st.tasks.list({ project: project.name }).length,
      skillCount: Object.keys(skills).length,
      notes: humanNotes(st, project.name),
      memory: memoryNote(st, project.name),
      teams: st.teams.all(),
      skills
    };
  });
  if (s0.paused) return { ok: false, error: "Duraklatıldı. Önce üstteki \"Devam et\"e basın." };
  const project = s0.project;
  if (!project) return { ok: false, error: "Proje bulunamadı." };
  const inbox = inboxDir(project.name);
  await fs.mkdir(path.join(project.path, APP_DIR), { recursive: true });
  const files = await listRequirementFiles(project, inbox);
  const run = await write("manager", "manager", st => {
    const p = st.projects.get(projectName);
    if (!p) return null;
    p.planStatus = "planning"; delete p.planNote;
    st.projects.put(projectName, p);
    const manager = st.settings.get().manager;
    const r = st.runs.insert({ taskId: 0, agent: "manager", ...managerRunTag(manager), kind: "plan", project: projectName, startedAt: new Date().toISOString(), status: "running", workdir: project.path, output: "" });
    return { id: r.id, manager };
  });
  if (!run) return { ok: false, error: "Proje bulunamadı." };
  const planSkills = await loadSkillsForManager(s0);
  const planTeams = Object.fromEntries(Object.entries(s0.teams).filter(([, t]) => !t.project || t.project === project.name));
  void executeManager("plan", planPrompt(project, files, s0.settings, s0.skillCount, s0.notes, planSkills, planTeams, s0.memory), run.id, project.path, [COLLAB_DIR], run.manager, s0.settings.managerCommands, async (ok, out) => {
    const roadmapPath = path.join(project.path, APP_DIR, "ROADMAP.md");
    let roadmap = false;
    try { await fs.access(roadmapPath); roadmap = true; } catch { /* missing */ }
    await write("manager", "manager", st => {
      const p = st.projects.get(projectName);
      const created = st.tasks.list({ project: projectName }).length - s0.before;
      if (p) {
        p.planStatus = ok && roadmap ? "ready" : "error"; p.plannedAt = new Date().toISOString();
        p.planNote = ok && roadmap ? `${created} görev oluşturuldu.` : (roadmap ? out.slice(-400) : "Yol haritası dosyası oluşmadı. " + out.slice(-300));
        st.projects.put(projectName, p);
      }
      addMessage(st, {
        from: "manager", to: "all", project: projectName,
        text: ok && roadmap ? `"${projectName}" için plan hazır: ${created} görev oluşturuldu. Yol haritası: ${roadmapPath}` : `"${projectName}" planı tamamlanamadı: ${(p?.planNote ?? "").slice(0, 300)}`
      });
    });
  }, project.name, handOff());
  return { ok: true };
}

function maybeStartReview(): Promise<void> {
  if (Date.now() < managerBackoffUntil) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartReviewWithSlot(handOff));
}

async function maybeStartReviewWithSlot(handOff: () => () => void) {
  const snap = await read(st => {
    const settings = st.settings.get();
    if (!settings.autoReview) return null;
    const eligible = st.tasks.list({ status: "review" }).filter(t => (reviewAttempts.get(t.id) ?? 0) < 2);
    if (!eligible.length) return null;
    const projects = st.projects.all();
    const validProj = (name?: string) => (name && Object.hasOwn(projects, name) ? name : undefined);
    const proj = validProj(eligible[0]!.project);
    const tasks = eligible.filter(t => validProj(t.project) === proj).slice(0, 8);
    return {
      settings,
      proj,
      tasks,
      projects,
      teams: st.teams.all(),
      skills: st.skills.all(),
      notes: humanNotes(st, proj),
      memory: memoryNote(st, proj)
    };
  });
  if (!snap) return;
  const { settings, proj, tasks, projects, teams, notes, memory } = snap;
  const projDir = proj ? projects[proj]!.path : undefined;
  let cwd = COLLAB_DIR;
  if (projDir) { try { await fs.access(projDir); cwd = projDir; } catch { /* missing */ } }
  const dirs = [...new Set([...(projDir && cwd === projDir ? [projDir] : []), path.join(COLLAB_DIR, "worktrees")])];
  const run = await write("manager", "manager", st => {
    const manager = st.settings.get().manager;
    const r = st.runs.insert({ taskId: tasks[0]!.id, agent: "manager", ...managerRunTag(manager), kind: "review", ...(proj ? { project: proj } : {}), startedAt: new Date().toISOString(), status: "running", workdir: cwd, output: "" });
    return { id: r.id, manager };
  });
  const ids = tasks.map(t => t.id);
  const reviewSkills = await loadSkillsForManager(snap);
  const projectsForPrompt = proj ? { [proj]: projects[proj]! } : projects;
  const teamsForPrompt = proj ? Object.fromEntries(Object.entries(teams).filter(([n, t]) => t.project === proj || tasks.some(tk => tk.team === n))) : teams;
  void executeManager("review", reviewPrompt(tasks, settings, projectsForPrompt, notes, reviewSkills, teamsForPrompt, memory), run.id, cwd, [...dirs.filter(d => d !== cwd), ...(Object.keys(teamsForPrompt).length ? [path.join(COLLAB_DIR, "bridges")] : [])], run.manager, settings.managerCommands, async () => {
    const after = await read(st => new Map(ids.map(id => [id, st.tasks.get(id)] as const)));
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
        addMessage(st, { from: "manager", to: "all", ...(p ? { project: p } : {}), text: `Otomatik inceleme #${group.join(", #")} için sonuç üretemedi; lütfen elle bakın.` });
      }
    });
    await afterManagerGit(proj);
  }, proj, handOff());
}

/** Builds the manager chat reply text when the manager did not call collab_send_message. */
export function chatReplyText(ok: boolean, out: string, tries: number): string {
  const trimmed = out.trim();
  if (ok && trimmed.length > 0) return trimmed.slice(-1500);
  if (!ok && trimmed.startsWith("Hazırlık hatası:")) {
    return trimmed.split(/\r?\n/, 1)[0]!.trim().slice(0, 300);
  }
  return "Mesajınıza yanıt üretemedim" + (tries + 1 >= 2 ? "." : "; bir kez daha deneyeceğim.");
}

const chatAttempts = new Map<number, number>(); // newest pending message id → tries
// Chat context: enough earlier messages for a longer conversation (an idea, the manager's questions, the answers, a project proposal).
const CHAT_RECENT = 30;
const CHAT_RECENT_CHARS = 2000;
const CHAT_PENDING_CHARS = 8000;

/** The user wrote to the manager and nobody answered yet: run the manager once to reply (and act). */
function maybeStartChat(): Promise<void> {
  if (Date.now() < managerBackoffUntil) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartChatWithSlot(handOff));
}

async function maybeStartChatWithSlot(handOff: () => () => void) {
  const fmtCap = (cap: number) => (m: { at: string; from: string; text: string }) => "[" + m.at.slice(0, 16).replace("T", " ") + "] " + m.from + ": " + m.text.slice(0, cap);
  const fmt = fmtCap(CHAT_PENDING_CHARS);
  const picked = await read(st => {
    const humans = new Set(Object.entries(st.agents.all()).filter(([, a]) => a.role === "human").map(([n]) => n));
    const projects = st.projects.all();
    const settings = st.settings.get();
    const convKeys: (string | null)[] = [null, ...Object.keys(projects)];
    let best: { proj: string | null; pend: Message[]; newest: number; oldest: number; tries: number } | null = null;
    for (const key of convKeys) {
      const lastReply = st.messages.query({ conversation: key, from: "manager", kind: "chat", last: 1 })[0]?.id ?? 0;
      const from = key ? (projects[key]?.chatFrom ?? 0) : (settings.chatContextFrom ?? 0);
      const pend = st.messages
        .query({ conversation: key, toAny: ["manager"], afterId: Math.max(lastReply, from - 1) })
        .filter(m => humans.has(m.from));
      if (!pend.length) continue;
      const newest = pend[pend.length - 1]!.id;
      const tries = chatAttempts.get(newest) ?? 0;
      if (tries >= 2) continue;
      const oldest = pend[0]!.id;
      if (!best || oldest < best.oldest) best = { proj: key, pend, newest, oldest, tries };
    }
    if (!best) return null;
    const { proj, pend, newest, tries } = best;
    const pendIds = new Set(pend.map(m => m.id));
    const recent = chatContext(st, proj).messages.filter(m => m.id <= newest && !pendIds.has(m.id)).slice(-CHAT_RECENT).map(fmtCap(CHAT_RECENT_CHARS));
    const allTeams = st.teams.all();
    const skills = st.skills.all();
    return {
      proj,
      pend,
      newest,
      tries,
      recent,
      settings,
      projects,
      tasks: proj ? st.tasks.list({ project: proj }) : st.tasks.list(),
      teams: proj ? Object.fromEntries(Object.entries(allTeams).filter(([, t]) => !t.project || t.project === proj)) : allTeams,
      skills,
      memory: memoryNote(st, proj)
    };
  });
  if (!picked) return;
  const { proj, pend, newest, tries, recent, settings, projects, tasks: promptTasks, teams: promptTeams, skills: allSkills, memory } = picked;
  chatAttempts.set(newest, tries + 1);
  let cwd: string;
  let dirs: string[];
  if (proj) {
    const p = projects[proj]!;
    let exists = false;
    try { await fs.access(p.path); exists = true; } catch { /* missing */ }
    cwd = exists ? p.path : COLLAB_DIR;
    dirs = [...new Set([...(exists ? [p.path] : []), path.join(COLLAB_DIR, "worktrees")])].filter(d => d !== cwd);
  } else {
    const projs = Object.values(projects);
    cwd = projs.length === 1 ? projs[0]!.path : COLLAB_DIR;
    dirs = [...new Set([...projs.map(p => p.path), path.join(COLLAB_DIR, "worktrees")])].filter(d => d !== cwd);
  }
  const run = await write("manager", "manager", st => {
    const manager = st.settings.get().manager;
    const r = st.runs.insert({ taskId: 0, agent: "manager", ...managerRunTag(manager), kind: "chat", ...(proj ? { project: proj } : {}), startedAt: new Date().toISOString(), status: "running", workdir: cwd, output: "" });
    return { id: r.id, manager };
  });
  // a message that starts with /<skill-name> invokes that library skill: its text goes into this run's prompt (within a budget)
  const invoked: { name: string; content: string }[] = [];
  const byLower = new Map(Object.keys(allSkills).map(n => [n.toLowerCase(), n]));
  let budget = 12_000;
  for (const m of pend) {
    const mm = /^\/(\S+)/.exec(m.text.trim());
    const real = mm ? byLower.get(mm[1]!.toLowerCase()) : undefined;
    if (!real || invoked.some(x => x.name === real) || budget < 500) continue;
    let content = (await readSkillContent(real, allSkills[real])).trim();
    if (content.length > budget) content = content.slice(0, budget) + "\n…[skill truncated to fit the prompt]";
    budget -= content.length;
    invoked.push({ name: real, content });
  }
  const skills = await loadSkillsForManager({ skills: allSkills });
  const promptProjects = proj ? { [proj]: projects[proj]! } : projects;
  void executeManager("chat", chatPrompt(pend.map(fmt), recent, promptTasks, settings, promptProjects, skills, promptTeams, memory, skillFolderBlock(skillDir()) + invokedSkillsBlock(invoked, skillDir()) + (settings.managerFigma && getEngine(settings.manager.engine)?.figma === true ? figmaBlock(skillDir()) : "")), run.id, cwd, dirs, run.manager, settings.managerCommands, async (ok, out) => {
    await write("manager", "manager", st => {
      const replied = messagesFor(st, proj).filter(m => m.from === "manager" && m.id > newest);
      if (replied.length) {
        for (const m of replied) st.messages.update(m.id, { kind: "chat" });
        return; // it answered through collab_send_message
      }
      const hasReply = ok && out.trim().length > 0;
      const text = chatReplyText(ok, out, tries);
      addMessage(st, { from: "manager", to: "all", text, ...(proj ? { project: proj } : {}), ...(hasReply ? { kind: "chat" } : {}) });
    });
    // /compact: the summary note is written, so older chat can be dropped from the manager's context now
    if (pend.some(m => m.text.startsWith("[/compact]"))) await write("manager", "manager", st => { setChatFrom(st, proj, st.messages.nextId()); }).catch(() => undefined);
    await afterManagerGit(proj ?? undefined);
  }, proj ?? undefined, handOff());
}

const TRIAGE_BATCH = 6; // blocked tasks the manager looks at in one run
const TRIAGE_MAX = 3; // automatic diagnoses per task (each one may reopen it)

/** The manager looks at blocked tasks, finds out why they stopped and reopens them with a fix (or leaves them with a clear note). */
function maybeStartTriage(): Promise<void> {
  if (Date.now() < managerBackoffUntil) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartTriageWithSlot(handOff));
}

async function maybeStartTriageWithSlot(handOff: () => () => void) {
  const snap = await read(st => {
    const settings = st.settings.get();
    if (!settings.autoReview) return null; // same switch as the automatic review
    const eligible = st.tasks.list({ status: "blocked" }).filter(t => (t.triages ?? 0) < TRIAGE_MAX && (t.triagedLog ?? -1) !== t.log.length);
    if (!eligible.length) return null;
    const projects = st.projects.all();
    const validProj = (name?: string) => (name && Object.hasOwn(projects, name) ? name : undefined);
    const proj = validProj(eligible[0]!.project);
    const tasks = eligible.filter(t => validProj(t.project) === proj).slice(0, TRIAGE_BATCH);
    const items = tasks.map(t => ({ task: t, lastOut: st.runs.lastWorkerOutput(t.id)?.output ?? "" }));
    return {
      settings,
      proj,
      tasks,
      items,
      projects,
      teams: st.teams.all(),
      memory: memoryNote(st, proj)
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
    const manager = st.settings.get().manager;
    const r = st.runs.insert({ taskId: ids[0]!, agent: "manager", ...managerRunTag(manager), kind: "triage", ...(proj ? { project: proj } : {}), startedAt: new Date().toISOString(), status: "running", workdir: cwd, output: "" });
    for (const id of ids) {
      const t = st.tasks.get(id);
      if (t) st.tasks.update(id, { triages: (t.triages ?? 0) + 1, triagedLog: t.log.length });
    }
    return { id: r.id, manager };
  });
  const projectsForPrompt = proj ? { [proj]: projects[proj]! } : projects;
  const teamsForPrompt = proj ? Object.fromEntries(Object.entries(teams).filter(([n, t]) => t.project === proj || tasks.some(tk => tk.team === n))) : teams;
  void executeManager("triage", triagePrompt(items, settings, projectsForPrompt, teamsForPrompt, memory), run.id, cwd, dirs, run.manager, settings.managerCommands, async () => {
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

// ------------------------------------------------------------------ git housekeeping ----

let sweeping = false;
let lastSweep = 0;
const SWEEP_EVERY_MS = 60_000;

/** Removes worktrees that are no longer needed and verifies the merge of done tasks (worktrees.ts). One sweep at a time. */
async function sweep(project?: string) {
  if (sweeping) return;
  sweeping = true;
  try { await sweepWorktrees(isRunning, project); } catch { /* best effort */ } finally { sweeping = false; lastSweep = Date.now(); }
}

/**
 * After a review/chat/triage manager run: a merge of a collab/* branch it left unfinished (conflicts) in the project folder is aborted
 * (the prompt asks for that, this makes sure), then the project's worktrees are swept so a done task's merge is verified right away.
 */
async function afterManagerGit(project?: string) {
  try {
    const p = project ? await read(st => st.projects.get(project)) : undefined;
    if (p?.git) {
      const branch = await abortCollabMerge(p.path).catch(() => null);
      if (branch) await write("dispatcher", "system", st => {
        const now = new Date().toISOString();
        const owner = st.runs.list({ kind: "worker", project: p.name }).find(r => r.branch === branch);
        const note = `Üst ajanın yarım kalan birleştirmesi geri alındı (git merge --abort): ${branch}. Çakışma çözülmeden görev bitti sayılmamalı.`;
        if (owner && st.tasks.get(owner.taskId)) st.tasks.addLog(owner.taskId, { by: "dispatcher", at: now, note });
        addMessage(st, { from: "dispatcher", to: "all", project: p.name, text: note });
      }).catch(() => undefined);
    }
  } catch { /* best effort */ }
  await sweep(project);
}

// ------------------------------------------------------------------ loop ----

export function startDispatcher(log: (m: string) => void) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const { settings, todo } = await read(st => ({ settings: st.settings.get(), todo: st.tasks.list({ status: "todo" }).length > 0 }));
      await maybeStartChat(); // replying to the user is allowed while paused: it starts no workers
      if (Date.now() - lastSweep >= SWEEP_EVERY_MS) void sweep();
      if (settings.paused || holdNewWork) return; // global pause or panel closed: start nothing (running jobs finish on their own)
      const activeWorkers = [...handles.values()].filter(h => h.kind === "worker").length;
      const free = Math.max(0, Math.min(6, settings.parallel) - activeWorkers);
      if (free > 0 && todo) await startWorkers(free);
      await maybeStartReview();
      await maybeStartTriage();
    } catch (e) { log(`dispatcher: ${(e as Error).message}`); }
    finally { busy = false; }
  };
  // Runs recorded as "running" by a previous process are dead now: mark them failed and free their tasks / projects.
  void migrateLegacySkills("dispatcher").catch(() => undefined);
  void write("dispatcher", "system", st => {
    const stale: { pid: number; engine: string }[] = [];
    // Manager messages written before Message.kind existed answered the chat: mark them so old questions do not look unanswered.
    const settings = st.settings.get();
    if (!settings.chatKindMigrated) {
      for (const m of st.messages.query({ from: "manager" })) if (!m.kind) st.messages.update(m.id, { kind: "chat" });
      settings.chatKindMigrated = true;
      st.settings.set(settings);
    }
    for (const r of st.runs.list({ status: "running" })) {
      if (r.pid) stale.push({ pid: r.pid, engine: r.engine ?? r.model.split(":")[0] ?? "" });
      const now = new Date().toISOString();
      st.runs.update(r.id, { status: "error", endedAt: now, output: r.output + "\n[panel yeniden başlatıldı]" });
      if (r.kind === "worker") {
        const t = st.tasks.get(r.taskId);
        if (t && t.status === "in_progress") {
          st.tasks.update(t.id, { status: "todo", assignee: null });
          st.tasks.addLog(t.id, { by: "dispatcher", at: now, note: "Panel yeniden başlatıldığı için görev geri alındı." });
        }
      }
      if (r.kind === "plan" && r.project) {
        const p = st.projects.get(r.project);
        if (p?.planStatus === "planning") {
          p.planStatus = "error";
          p.planNote = "Panel yeniden başlatıldı; planı tekrar başlatın.";
          st.projects.put(r.project, p);
        }
      }
    }
    for (const [name, p] of Object.entries(st.projects.all())) {
      const iv = p.interview;
      if (iv?.status === "thinking") {
        iv.status = "error"; iv.error = "Panel yeniden başlatıldı; Tekrar dene."; delete iv.runId; iv.updatedAt = new Date().toISOString();
        st.projects.put(name, p);
      }
    }
    return { stale, repos: Object.values(st.projects.all()).filter(p => p.git).map(p => p.path) };
  }).then(async ({ stale, repos }) => {
    // engines run detached (own process group): one left by the previous process may still be alive. Best effort, pid-reuse guarded.
    for (const s of stale) await killStaleRun(s.pid, s.engine).catch(() => false);
    for (const repo of repos) await pruneWorktrees(repo).catch(() => undefined);
    lastSweep = 0;
  }).catch(() => undefined);
  setInterval(() => void tick(), 3000).unref();
}

/** Stops every live run. `sync` is for process exit (signal handlers), where an async taskkill would never run. */
export function stopAll(sync = false) { for (const id of [...handles.keys()]) stopRun(id, sync); }
