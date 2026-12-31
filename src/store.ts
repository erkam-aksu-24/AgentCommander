/**
 * Shared state types, defaults, and pure helpers used by both the MCP server (index.ts) and the dashboard (dashboard.ts).
 * State is reached through src/db/tx.ts (`read` / `write`).
 */
import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Long-form path: Windows 8.3 short names ("ERKAM~1") make Claude Code's permission check treat the folder as suspicious and demand manual approval. */
export function longPath(p: string): string { try { return realpathSync.native(p); } catch { return p; } }
export const COLLAB_DIR = longPath(path.resolve(process.env.COLLAB_DIR ?? path.join(os.homedir(), ".collab-workspace")));

export interface Message { id: number; from: string; to: string; text: string; at: string; project?: string; kind?: "chat"; card?: ChatCard }
/** Questions the manager asked in chat (collab_ask_user); `answers` is set once the user answered them on the card. */
export interface ChatQuestionsCard { type: "questions"; questions: InterviewQuestion[]; answers?: InterviewAnswer[] }
/** A project the manager proposed in chat (collab_propose_project); nothing is created until the user confirms on the card. */
export interface ChatProjectCard {
  type: "project"; name: string; path: string; brief: string; conventions?: string;
  draft?: { requirements: string; agents: string; teams?: DraftTeam[] };
  status?: "created" | "dismissed";
}
export type ChatCard = ChatQuestionsCard | ChatProjectCard;
export type TaskStatus = "todo" | "in_progress" | "review" | "blocked" | "done";
export const TASK_STATUSES = ["todo", "in_progress", "review", "blocked", "done"] as const;
/** Task difficulty 1 (trivial) … 6 (hardest). The manager rates each task; settings.team maps a level to an engine + model. */
export const LEVELS = [1, 2, 3, 4, 5, 6] as const;
export const LEVEL_LABELS: Record<number, string> = { 1: "Çok basit", 2: "Basit", 3: "Orta", 4: "Zor", 5: "Çok zor", 6: "En zor" };
export type Engine = string;
export type Permission = "edits" | "sandbox" | "full";
export interface ModelInfo { id: string; name: string }
/** Who does the work for a level: a registered engine id ("agy", "claude", "codex", ...) and a model id in that engine's own format (e.g. "opus-high", "gpt-5.5@high"). */
export interface TeamSlot {
  engine: Engine; model: string;
  /** Levels only: the agent profile that does this level's work. engine/model above are what the level goes back to without it. */
  profile?: string;
}
/** A named way of working: a level or a team points to it (see profiles.ts). */
export interface AgentProfile {
  name: string; description?: string;
  engine: Engine; model: string;
  /** Unset = the general permission mode. */
  permission?: Permission;
  /** Read like task skills: inline while they fit, the rest on demand. */
  skills: string[];
  instructions?: string;
  createdAt: string;
}
export interface Settings {
  team: Record<string, TeamSlot>; // keys "1".."6"
  /** Per level (keys "1".."6"): engine/model that takes over when the level's engine hits its quota/rate limit or is not signed in. null = no fallback. */
  fallback?: Record<string, TeamSlot | null>;
  /** The top agent (headless, on an engine that can manage) that plans projects and reviews finished work. Old saved `{ model }` reads as engine "claude". */
  manager: { engine: Engine; model: string };
  /** Agent profiles by name. Not to be confused with State.profiles (legacy data). */
  profiles?: Record<string, AgentProfile>;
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
  /** Language for roadmap, task text, notes and reports (what agents write). */
  language: "tr" | "en";
  /** Language of the dashboard and of the server's own user-facing messages (src/i18n). Separate from `language`. */
  uiLanguage: "tr" | "en";
  /** Command prefixes the manager may run while reviewing (e.g. dotnet, npm). Each becomes Bash(<cmd>:*). */
  managerCommands: string[];
  /** Daily budget for all projects together. */
  budget?: Budget;
  /** Task folders untouched for this many days are removed, their branches stay (see cleanup.ts). Unset = never. */
  cleanupDays?: number;
  /** Command prefixes workers may run in "sandbox" mode on engines without a sandbox of their own (see commands.ts). Unset = none. */
  workerCommands?: string[];
  /** Memory system; unset = the defaults in memory.ts. */
  memory?: MemorySettings;
  /** User's own soft cap: runs per day per engine id. The usage view warns near and at the cap (see usage.ts). Not the provider's real quota. */
  usageLimits?: Record<Engine, number>;
  models: ModelInfo[]; modelsAt?: number; // cached `agy models`
}
export const defaultSettings = (): Settings => ({
  team: {
    // Mixed on purpose so neither Antigravity nor Claude credits run out: cheap/fast Gemini for the many easy tasks,
    // Claude for tricky logic and the hardest work (the manager is Claude too), Gemini Neon for multi-file/architecture work.
    "1": { engine: "agy", model: "gemini-4-hydrogen-low" },
    "2": { engine: "agy", model: "gemini-4-hydrogen-medium" },
    "3": { engine: "agy", model: "gemini-4-hydrogen-high" },
    "4": { engine: "claude", model: "sonnet-high" },
    "5": { engine: "agy", model: "gemini-4-neon-xhigh" },
    "6": { engine: "claude", model: "opus-xhigh" }
  },
  // Each fallback is on the other provider, so a quota error on one side moves the work instead of blocking it.
  fallback: {
    "1": { engine: "claude", model: "haiku-low" },
    "2": { engine: "claude", model: "haiku-medium" },
    "3": { engine: "claude", model: "sonnet-medium" },
    "4": { engine: "agy", model: "gemini-4-neon-high" },
    "5": { engine: "claude", model: "opus-high" },
    "6": { engine: "agy", model: "gemini-4-neon-xhigh" }
  },
  manager: { engine: "claude", model: "sonnet" }, parallel: 2, autoReview: true, worktrees: true, permission: "sandbox", paused: false, context7: false, language: "tr", uiLanguage: "tr", managerCommands: ["git", "dotnet", "npm", "node", "python", "pytest", "go", "cargo"], models: []
});
/** A comment on one line of a task's diff. side: line number in the new or the old version of the file; `code` is the line itself. */
export interface ReviewComment { file: string; line: number; side: "new" | "old"; code: string; text: string }
export interface TaskRework { runId: number; by: string; note?: string; comments?: ReviewComment[]; /** The work did not merge cleanly when it was sent back. */ conflict?: { target: string; files: string[] } }
export interface Task {
  id: number; title: string; description: string; status: TaskStatus; project?: string; priority?: "low" | "medium" | "high" | "critical";
  /** Manager's difficulty rating 1–6 → engine/model via settings.team. `model` ("<engine>:<model>", e.g. "claude:opus-high") overrides it. */
  level?: number; model?: string; dependsOn?: number[]; skills?: string[];
  /** Name of the team (state.teams) that does this task; it supplies skills, instructions, start order and the bridge to other teams. */
  team?: string;
  /** Attempts recorded before this run id do not count toward the automatic-retry limit (set when the task is reopened on purpose). */
  attemptsSince?: number;
  /** Automatic diagnoses of this blocked task so far, and the log length they looked at. */
  triages?: number; triagedLog?: number;
  /** Created by an agent outside a user-started plan/chat while permission was "full": the dispatcher skips it until a human approves it. */
  needsApproval?: boolean;
  /** Sent back from review: the next worker run continues from this run's work and follows the request. Cleared when it is back in review. */
  rework?: TaskRework;
  /** The manager's recommendation to approve, for projects where the user has the last word (Project.finalApproval). */
  opinion?: { runId: number; by: string; at: string; note: string };
  assignee: string | null; createdBy: string; createdAt: string; updatedAt: string;
  log: { by: string; at: string; note: string }[];
}
/** A hand-driven worker (Antigravity IDE) from older versions. The dashboard no longer creates or edits these; stored ones are kept as data only. */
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
  /** Agent profile of this team's workers; goes before the level's. */
  profile?: string;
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
/** Commands run in a finished task's folder before its review (see gate.ts). Off unless the user turns it on for the project. */
export interface ProjectGate { enabled: boolean; commands: string[] }
/**
 * Result of a worker run's checks. failed = a command failed (the worker's work is not good yet); error = the checks could not run
 * (dependency install failed), so nothing was verified and the worker is not blamed.
 */
export interface RunGate {
  status: "running" | "passed" | "failed" | "error";
  /** The command running now, or the one that failed. */
  command?: string;
  timedOut?: boolean;
  /** End of the failed command's output. */
  output?: string;
  steps: { command: string; ok: boolean; ms: number }[];
  /** While running: which step this is, counting the dependency install as one. */
  at?: { step: number; total: number };
}
/** Everything a memory record can be. preference = how the user works and what output they expect, in every project; request…result are single facts of one project; a module describes one part of the project; profile and summary describe the whole. */
export type MemoryKind = "preference" | "request" | "decision" | "constraint" | "fact" | "result" | "module" | "profile" | "summary";
/** The raw record a memory comes from. `quote` is a passage that code found in it word for word; it outlives the raw record. */
export interface MemorySource { type: "message" | "task" | "note" | "panel"; id: number; at?: string; quote?: string }
/** Whom a rule is for: the manager, or the workers (all of them, or those with a task of one of these levels). */
export interface RuleTarget { role: "manager" | "worker"; levels?: number[] }
/** One memory record (src/memory.ts). */
export interface Memory {
  id: number;
  /** Project.id; null = not about one project. */
  project: string | null;
  kind: MemoryKind;
  /** The part of the project a module record describes. */
  topic?: string;
  text: string;
  /** "user" only when every source is the user's own words; everything else is an agent's or the system's account. */
  origin: "user" | "agent";
  /** Never empty. */
  sources: MemorySource[];
  /** The user keeps this one: the memory agent cannot change it and it goes into every prompt first. */
  pinned?: boolean;
  /** The user wrote or corrected the text: the memory agent cannot change it. */
  edited?: boolean;
  /** stale = kept for history, not given to agents any more. */
  status: "active" | "stale";
  /** The record that replaced this one. */
  mergedInto?: number;
  /** Rules only (memory-config.ts isRule): whom it is for; unset = everyone. */
  target?: RuleTarget;
  /** Project rules only: the general rule that does not apply in this project because this one does. */
  overrides?: number;
  createdAt: string; updatedAt: string;
}
export interface MemorySettings {
  /** Off = nothing is recorded and prompts carry no memory. */
  enabled: boolean;
  /** Who turns raw records into memory. Unset = fixed rules, no engine. */
  agent?: { engine: Engine; model: string };
  /** The agent runs after this many new user messages, … */
  everyMessages: number;
  /** … or once nothing new came in for this long, … */
  idleMinutes: number;
  /** … but never more often than this. */
  minIntervalMinutes: number;
}
export interface Project {
  /** Stable identity (memory.ts projectId): stays when the project is renamed or taken off the list and added again. */
  id?: string;
  name: string; path: string; git: boolean;
  /** What the user wants, in their own words; given to the manager when planning. */
  brief?: string;
  /** Binding rules for every agent on this project (naming, language, style…). Injected into plan, review and worker prompts. */
  conventions?: string;
  gate?: ProjectGate;
  /** Only the user finishes this project's tasks: the manager reviews and records a recommendation, it cannot set a task to done. */
  finalApproval?: boolean;
  /** Daily budget of this project. */
  budget?: Budget;
  planStatus?: "idle" | "planning" | "ready" | "error"; plannedAt?: string; planNote?: string;
  /** Chat messages with an id below this are not shown to the manager in this project's chat (set by /temizle and after /compact). */
  chatFrom?: number;
  interview?: Interview;
  /** Set while the project is archived: hidden from the lists, and no work starts in it. */
  archivedAt?: string;
}
/** What a run used, as far as its engine reports it (engines/usage.ts). */
export interface RunUsage {
  /** Input that did not come from the cache, plus output: the number that compares between engines. */
  tokens: number;
  input?: number; output?: number; cacheRead?: number; cacheWrite?: number;
  /** The engine's own estimate at API prices. With a subscription nothing is billed per token. */
  costUsd?: number;
  /** The run was cut off before its final numbers; the real use may be higher. */
  partial?: boolean;
}
/** Daily limits; an unset field means no limit (budget.ts). */
export interface Budget { usd?: number; tokens?: number }
export interface Run {
  id: number; taskId: number; agent: string; model: string; startedAt: string; endedAt?: string;
  status: "running" | "ok" | "error"; workdir: string; branch?: string; output: string; pid?: number;
  /** worker = task execution; plan / review = a manager (Claude) run. */
  kind?: "worker" | "plan" | "review" | "chat" | "triage" | "interview" | "memory"; engine?: Engine; project?: string;
  /** Stopped by the user (Durdur / pause-now): does not count as a failed attempt. */
  stopped?: boolean;
  /** The commit the run's git worktree was created from: lets the dashboard show exactly what this run changed, even after a merge. */
  baseCommit?: string;
  /** Automatic checks of this worker run (Project.gate). */
  gate?: RunGate;
  usage?: RunUsage;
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
  /** Only in the in-memory store used by tests: the database has its own table and the panel asks for memory separately. */
  memories?: Memory[]; nextMemoryId?: number;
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
