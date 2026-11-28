/**
 * Shared state store used by both the MCP server (index.ts) and the dashboard (dashboard.ts).
 * One JSON file, guarded by a cross-process lock; writes are atomic (tmp + rename).
 */
import { promises as fs, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Long-form path: Windows 8.3 short names ("ERKAM~1") make Claude Code's permission check treat the folder as suspicious and demand manual approval. */
export function longPath(p: string): string { try { return realpathSync.native(p); } catch { return p; } }
export const COLLAB_DIR = longPath(path.resolve(process.env.COLLAB_DIR ?? path.join(os.homedir(), ".collab-workspace")));
const STATE_FILE = path.join(COLLAB_DIR, "state.json");
const LOCK_DIR = path.join(COLLAB_DIR, "state.lock");
const MAX_MESSAGES_KEPT = 1000;
const MAX_RUNS_KEPT = 200;

export interface Message { id: number; from: string; to: string; text: string; at: string; project?: string; kind?: "chat" }
export type TaskStatus = "todo" | "in_progress" | "review" | "blocked" | "done";
export const TASK_STATUSES = ["todo", "in_progress", "review", "blocked", "done"] as const;
/** Task difficulty 1 (trivial) … 6 (hardest). The manager rates each task; settings.team maps a level to an engine + model. */
export const LEVELS = [1, 2, 3, 4, 5, 6] as const;
export const LEVEL_LABELS: Record<number, string> = { 1: "Çok basit", 2: "Basit", 3: "Orta", 4: "Zor", 5: "Çok zor", 6: "En zor" };
export type Engine = "agy" | "claude";
export type Permission = "edits" | "sandbox" | "full";
export interface ModelInfo { id: string; name: string }
/** Who does the work for a level: the Antigravity CLI (any `agy models` id) or Claude Code headless (alias haiku | sonnet | opus, optionally "-<effort>", e.g. "opus-high"). */
export interface TeamSlot { engine: Engine; model: string }
export interface Settings {
  team: Record<string, TeamSlot>; // keys "1".."6"
  /** The top agent (Claude Code, headless) that plans projects and reviews finished work. */
  manager: { model: string };
  parallel: number; // how many worker runs may run at once
  autoReview: boolean; // start a manager review run when tasks reach `review`
  worktrees: boolean; // run each task of a git project in its own worktree/branch
  /** What workers may do. edits = edit files only (shell commands are refused); sandbox = agy runs commands inside its OS sandbox (recommended); full = all permissions auto-approved (dangerous, opt-in). */
  permission: Permission;
  /** Global pause: nothing new starts (workers, reviews, plans). Running jobs may finish or be stopped; resume continues where it left off. */
  paused: boolean; pausedAt?: string;
  /** Give every agent the Context7 docs tool (see context7.ts). */
  context7: boolean;
  /** Chat messages with an id below this are not shown to the manager (set by /temizle and after /compact). */
  chatContextFrom?: number;
  /** Set once the pre-existing manager messages were marked as chat replies (Message.kind), so old questions are not answered again. */
  chatKindMigrated?: boolean;
  /** Extra Antigravity sandbox allow rules, one per entry: read_url(host), read_file(path), write_file(path), command(...). Added to the built-in package-manager defaults (see sandbox.ts). */
  sandboxAllow?: string[];
  /** Give the manager (headless Claude) the Figma MCP server, and only that one. Uses the Figma login Claude Code already has. */
  managerFigma?: boolean;
  /** Language for roadmap, task text, notes and reports. */
  language: "tr" | "en";
  /** Command prefixes the manager may run while reviewing (e.g. dotnet, npm). Each becomes Bash(<cmd>:*). */
  managerCommands: string[];
  models: ModelInfo[]; modelsAt?: number; // cached `agy models`
}
export const defaultSettings = (): Settings => ({
  team: {
    // Mixed on purpose so neither Antigravity nor Claude credits run out: cheap/fast Gemini for the many easy tasks,
    // Claude for tricky logic and the hardest work (the manager is Claude too), Gemini Neon for multi-file/architecture work.
    "1": { engine: "agy", model: "gemini-3.8-flash-low" },
    "2": { engine: "agy", model: "gemini-3.8-flash-medium" },
    "3": { engine: "agy", model: "gemini-4-hydrogen-high" },
    "4": { engine: "claude", model: "sonnet-high" },
    "5": { engine: "agy", model: "gemini-4-neon-xhigh" },
    "6": { engine: "claude", model: "opus-xhigh" }
  },
  manager: { model: "sonnet" }, parallel: 2, autoReview: true, worktrees: true, permission: "sandbox", paused: false, context7: false, language: "tr", managerCommands: ["git", "dotnet", "npm", "node", "python", "pytest", "go", "cargo"], models: []
});
export interface Task {
  id: number; title: string; description: string; status: TaskStatus; project?: string; priority?: "low" | "medium" | "high" | "critical";
  /** Manager's difficulty rating 1–6 → engine/model via settings.team. `model` ("agy:<id>" or "claude:<alias>") overrides it. */
  level?: number; model?: string; dependsOn?: number[]; skills?: string[];
  /** Name of the team (state.teams) that does this task; it supplies skills, instructions, start order and the bridge to other teams. */
  team?: string;
  /** Attempts recorded before this run id do not count toward the automatic-retry limit (set when the task is reopened on purpose). */
  attemptsSince?: number;
  /** Automatic diagnoses of this blocked task so far, and the log length they looked at. */
  triages?: number; triagedLog?: number;
  assignee: string | null; createdBy: string; createdAt: string; updatedAt: string;
  log: { by: string; at: string; note: string }[];
}
/** A hand-driven worker (Antigravity IDE) the user manages from the dashboard. Automatic workers need no profile: the team table decides. */
export interface Profile {
  name: string; model: string; mode: "manual"; enabled: boolean;
  skills: string[]; project?: string; useWorktree: boolean; extraInstructions: string; createdAt: string;
  lastError?: string; pausedUntil?: number;
}
/** Metadata only: the SKILL.md body is stored in <COLLAB_DIR>/skills/<name>.md (see skills.ts). `content` exists only on legacy states. */
export interface Skill {
  name: string; description?: string; source?: string; size?: number; content?: string; updatedAt: string;
  /** Who gets the text in their prompt: every worker AND the manager (global), the manager only, and/or workers running tasks of these levels. */
  global: boolean; manager?: boolean; levels?: number[];
}
/** A group of workers with a shared job (backend, frontend, design…). See teams.ts. */
export interface Team {
  name: string; description?: string;
  /** Default project (folder) of this team's tasks. */
  project?: string;
  /** Skills every worker of this team gets: the first ones inline within the prompt budget, the rest as a read-on-demand index. */
  skills: string[];
  /** Standing instructions for this team's workers (style, tone, tech choices…). */
  instructions?: string;
  /** Teams that must be completely done before this team's tasks start. Empty = starts at once, side by side with others. */
  startAfter: string[];
  /** Teams this one shares an API.md + CHANNEL.md bridge with (the link works in both directions). */
  talksTo: string[];
  /** This team writes the API contract of its bridges. */
  ownsApi?: boolean;
  createdAt: string;
}
export interface InterviewOption { label: string; description?: string; recommended?: boolean }
export interface InterviewQuestion { id: string; header: string; text: string; multi: boolean; options: InterviewOption[] }
export interface InterviewAnswer { questionId: string; selected: string[]; other?: string }
export interface DraftTeam { name: string; description: string; instructions: string; startAfter: string[]; talksTo: string[]; ownsApi: boolean; skills: { name: string; why: string }[] }
export interface InterviewDraft { brief: string; conventions: string; requirements: string; agents: string; teams?: DraftTeam[] }
export interface Interview {
  status: "thinking" | "asking" | "draft" | "error";
  turns: { questions: InterviewQuestion[]; answers?: InterviewAnswer[] }[];
  draft?: InterviewDraft; error?: string; runId?: number; finishRequested?: boolean;
  startedAt: string; updatedAt: string;
}
export interface Project {
  name: string; path: string; git: boolean;
  /** What the user wants, in their own words; given to the manager when planning. */
  brief?: string;
  /** Binding rules for every agent on this project (naming, language, style…). Injected into plan, review and worker prompts. */
  conventions?: string;
  planStatus?: "idle" | "planning" | "ready" | "error"; plannedAt?: string; planNote?: string;
  /** Chat messages with an id below this are not shown to the manager in this project's chat (set by /temizle and after /compact). */
  chatFrom?: number;
  interview?: Interview;
}
export interface Run {
  id: number; taskId: number; agent: string; model: string; startedAt: string; endedAt?: string;
  status: "running" | "ok" | "error"; workdir: string; branch?: string; output: string; pid?: number;
  /** worker = task execution; plan / review = a manager (Claude) run. */
  kind?: "worker" | "plan" | "review" | "chat" | "triage" | "interview"; engine?: Engine; project?: string;
  /** Stopped by the user (Durdur / pause-now): does not count as a failed attempt. */
  stopped?: boolean;
  /** The commit the run's git worktree was created from: lets the dashboard show exactly what this run changed, even after a merge. */
  baseCommit?: string;
}
export interface Note { content: string; updatedBy: string; updatedAt: string }
export interface FileLock { owner: string; reason: string; acquiredAt: string; expiresAt: number }
export interface State {
  nextMessageId: number; nextTaskId: number;
  messages: Message[]; tasks: Task[];
  notes: Record<string, Note>;
  locks: Record<string, FileLock>;
  agents: Record<string, { lastSeen: string; role?: string }>;
  cursors: Record<string, number>;
  profiles: Record<string, Profile>;
  skills: Record<string, Skill>;
  projects: Record<string, Project>;
  teams: Record<string, Team>;
  runs: Run[];
  nextRunId: number;
  settings: Settings;
}

export const emptyState = (): State => ({
  nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [],
  notes: {}, locks: {}, agents: {}, cursors: {},
  profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1, settings: defaultSettings()
});

/** Returns a task id that lies on a loop if task `id` depended on `deps`, else null. */
export function depsCreateCycle(tasks: { id: number; dependsOn?: number[] }[], id: number, deps: number[]): number | null {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const seen = new Set<number>();
  const stack = [...deps];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === id) return id;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const d of byId.get(cur)?.dependsOn ?? []) stack.push(d);
  }
  return null;
}

/** Deletes task `id` and removes it from other tasks' dependencies. Returns false if there is no such task. */
export function removeTask(s: { tasks: { id: number; dependsOn?: number[] }[] }, id: number): boolean {
  const i = s.tasks.findIndex(t => t.id === id);
  if (i < 0) return false;
  s.tasks.splice(i, 1);
  for (const t of s.tasks) {
    if (!t.dependsOn?.includes(id)) continue;
    t.dependsOn = t.dependsOn.filter(d => d !== id);
    if (!t.dependsOn.length) delete t.dependsOn;
  }
  return true;
}

const sleep =(ms: number) => new Promise(r => setTimeout(r, ms));
const TRANSIENT = new Set(["EEXIST", "EPERM", "EACCES", "EBUSY"]);

/** Retries a file operation that Windows rejects while another process (reader, antivirus, indexer) briefly holds the file. */
async function retryFs<T>(fn: () => Promise<T>, tries = 14): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (i >= tries || !["EPERM", "EACCES", "EBUSY"].includes(code)) throw e;
      await sleep(15 + i * 15 + Math.random() * 20);
    }
  }
}

async function acquireLock(): Promise<void> {
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      await fs.mkdir(LOCK_DIR);
      return;
    } catch (e) {
      if (!TRANSIENT.has((e as NodeJS.ErrnoException).code ?? "")) throw e; // Windows reports EPERM/EACCES/EBUSY while another process is deleting or holding the lock dir
      try { // break a stale lock left by a crashed process
        const st = await fs.stat(LOCK_DIR);
        if (Date.now() - st.mtimeMs > 10_000) await fs.rmdir(LOCK_DIR);
      } catch { /* raced with the owner; retry */ }
      if (Date.now() > deadline) throw new Error("Could not lock the shared workspace (busy for 8s). Try again.");
      await sleep(20 + Math.random() * 30);
    }
  }
}

async function load(): Promise<State> {
  try {
    const parsed = JSON.parse(await retryFs(() => fs.readFile(STATE_FILE, "utf8"))) as Partial<State>;
    const s: State = { ...emptyState(), ...parsed };
    const d = defaultSettings();
    const old = (parsed.settings ?? {}) as Partial<Settings> & { routing?: Record<string, string> };
    s.settings = { ...d, ...old, team: { ...d.team, ...(old.team ?? {}) }, manager: { ...d.manager, ...(old.manager ?? {}) } };
    if (old.routing && !old.team) { // migrate the 4-tier routing table to levels 1–6
      const r = old.routing, pick = (...k: string[]) => k.map(x => r[x]).find(Boolean);
      const set = (lv: string, id: string | undefined) => { if (id) s.settings.team[lv] = { engine: "agy", model: id }; };
      set("1", pick("simple")); set("2", pick("simple")); set("3", pick("medium")); set("4", pick("medium")); set("5", pick("hard")); set("6", pick("orchestrate"));
    }
    delete (s.settings as { routing?: unknown }).routing;
    if ((old as { skipPermissions?: boolean }).skipPermissions === true && !old.permission) s.settings.permission = "full"; // migrate the old boolean
    delete (s.settings as { skipPermissions?: unknown }).skipPermissions;
    for (const t of s.tasks) { // migrate difficulty words to levels
      const dw = (t as { difficulty?: string }).difficulty;
      if (dw) { t.level = t.level ?? ({ simple: 1, medium: 3, hard: 5, orchestrate: 6 } as Record<string, number>)[dw]; delete (t as { difficulty?: string }).difficulty; }
    }
    for (const [name, p] of Object.entries(s.profiles)) if ((p.mode as string) !== "manual") delete s.profiles[name]; // automatic workers are team-table driven now
    return s;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw new Error(`state.json is unreadable: ${(e as Error).message}`);
  }
}

/** Lock-free read (writes are atomic renames, so a read always sees a complete file). Does not mark presence. */
export async function readState(): Promise<State> {
  const s = await load();
  const now = Date.now();
  for (const [p, l] of Object.entries(s.locks)) if (l.expiresAt <= now) delete s.locks[p];
  return s;
}

type AppendItem = { file: string; line: string };
let currentQueue: AppendItem[] | null = null;
/** Queues a line to be appended to a file right after the current `withState` successfully commits `state.json`. */
export function queueAppend(file: string, line: string): void {
  currentQueue?.push({ file, line });
}

/** Run `fn` on the freshest state under the cross-process lock, then persist. Marks `actor` as seen. */
export async function withState<T>(actor: string, role: string | undefined, fn: (s: State) => T): Promise<T> {
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  await acquireLock();
  const myQueue: AppendItem[] = [];
  try {
    const state = await load();
    const now = Date.now();
    for (const [p, l] of Object.entries(state.locks)) if (l.expiresAt <= now) delete state.locks[p];
    state.agents[actor] = { lastSeen: new Date().toISOString(), ...(role ? { role } : {}) };
    const prevQueue = currentQueue;
    currentQueue = myQueue;
    let result: T;
    try {
      result = fn(state);
    } finally {
      currentQueue = prevQueue;
    }
    if (state.messages.length > MAX_MESSAGES_KEPT) state.messages = state.messages.slice(-MAX_MESSAGES_KEPT);
    if (state.runs.length > MAX_RUNS_KEPT) state.runs = state.runs.slice(-MAX_RUNS_KEPT);
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state, null, 2));
    await retryFs(() => fs.rename(tmp, STATE_FILE));
    for (const { file, line } of myQueue) {
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await retryFs(() => fs.appendFile(file, line, "utf8"));
      } catch (e) {
        console.error(`append failed (${file}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return result;
  } finally {
    await fs.rmdir(LOCK_DIR).catch(() => undefined);
  }
}
