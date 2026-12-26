/**
 * The state store's interface. Code outside src/db/ sees state only through `read(st => …)` / `write(actor, role, st => …)`
 * (src/db/tx.ts) and the repositories below. Two backends implement it during the move to SQLite (JSON file, SQLite);
 * the contract tests in scripts/db-contract.ts run against both, so every rule here must hold for both.
 *
 * Rules (both backends):
 * - One `write` is one transaction. Anything that reads, decides and writes (claiming a task, allocating an id, counting
 *   attempts) stays inside the same `write`. If `fn` throws, nothing is written (ids are not consumed either).
 * - `fn` is synchronous: no `await` while a transaction is open. `read`/`write` themselves return a Promise.
 * - A `write` or `read` started while another `write`/`read` of the same process runs its `fn` is rejected at once
 *   (its Promise rejects); the outer one is not affected.
 * - `write` first deletes expired file locks and marks `actor` as seen (agents[actor] = { lastSeen, role? }); `read` does neither.
 * - After `fn`, `write` keeps only the newest `keep.messages` messages and `keep.runs` runs.
 * - Every object a repository returns is a copy: changing it writes nothing. Change data with insert / update / put / delete.
 * - `update(id, patch)`: a key present in `patch` with the value `undefined` removes that field (today's `delete t.x`);
 *   keys absent from `patch` are left alone. Returns the updated copy, or undefined when there is no such record.
 * - Order: tasks, runs and messages in id order; dictionary records in insertion order (`put` on an existing key keeps its
 *   position; delete + put appends); a task's log in insertion order.
 * - An optional field that has no value is absent from the object (never present as undefined or null). `Task.assignee` is null when unassigned.
 * - Ids are never reused, even after a delete.
 */
import type { FileLock, Memory, Message, Note, Profile, Project, Run, Settings, Skill, State, Task, TaskStatus, Team } from "../store.js";

/** A keyed collection kept in insertion order (projects, teams, skills, profiles, notes, locks, agents). */
export interface Dict<T> {
  get(key: string): T | undefined;
  /** Every record, keys in insertion order. */
  all(): Record<string, T>;
  /** Insert, or replace the whole record keeping its position. */
  put(key: string, v: T): void;
  /** False when there was no such key. */
  delete(key: string): boolean;
}

/** All given fields must match. `assignee: null` = unassigned. */
export interface TaskFilter { status?: TaskStatus; project?: string; assignee?: string | null; team?: string }

export interface TasksRepo {
  get(id: number): Task | undefined;
  list(f?: TaskFilter): Task[];
  /** Allocates the next task id (state.nextTaskId) and stores `t` under it. `t.log` is stored as the initial log. */
  insert(t: Omit<Task, "id">): Task;
  /** The log is changed only through addLog. */
  update(id: number, patch: Partial<Omit<Task, "id" | "log">>): Task | undefined;
  /** Appends to the task's log; does nothing when there is no such task. Does not touch updatedAt. */
  addLog(id: number, e: Task["log"][number]): void;
  /** Same as store.removeTask: deletes the task and removes its id from other tasks' dependsOn (an emptied dependsOn is removed). */
  delete(id: number): boolean;
}

/** All given fields must match. */
export interface RunFilter { kind?: NonNullable<Run["kind"]>; taskId?: number; project?: string; status?: Run["status"] }

export interface RunsRepo {
  get(id: number): Run | undefined;
  /** Searches the whole kept history, not only the panel window. */
  list(f?: RunFilter): Run[];
  /** Allocates the next run id (state.nextRunId). */
  insert(r: Omit<Run, "id">): Run;
  update(id: number, patch: Partial<Omit<Run, "id">>): Run | undefined;
  /** Worker runs of the task that were not stopped by the user and have id >= sinceRunId (today's attempt count). */
  attempts(taskId: number, sinceRunId: number): number;
  /** Reported tokens and cost of the runs started since then, per project (null = no project). */
  spend(since: string): { project: string | null; usd: number; tokens: number }[];
  /** The newest worker run of the task whose output is not empty. */
  lastWorkerOutput(taskId: number): Run | undefined;
  /** The id the next insert will get (used for Task.attemptsSince). */
  nextId(): number;
}

/** All given conditions must hold. */
export interface MessageQuery {
  /** A project name = only that project's messages; null = only general messages (no project); omitted = every message. */
  conversation?: string | null;
  /** chat.visibleTo: a message without a project, or one in this project. */
  visibleTo?: string;
  /** id > afterId */
  afterId?: number;
  /** id >= minId */
  minId?: number;
  /** m.to is one of these */
  toAny?: string[];
  from?: string;
  notFrom?: string;
  /** m.to === "all" || m.to === x || m.from === x */
  involving?: string;
  /** m.kind === this */
  kind?: "chat";
  /** Only the newest N matches, still returned in ascending id order. */
  last?: number;
}

export interface MessagesRepo {
  /** Allocates the next message id (state.nextMessageId). */
  insert(m: Omit<Message, "id">): Message;
  update(id: number, patch: Partial<Omit<Message, "id">>): Message | undefined;
  query(q?: MessageQuery): Message[];
  /** The id the next insert will get (used for chat context boundaries). */
  nextId(): number;
}

/** All given fields must match. `project: null` = records that belong to no project. */
export interface MemoryFilter { project?: string | null; status?: Memory["status"]; kind?: Memory["kind"]; pinned?: boolean }

export interface MemoriesRepo {
  get(id: number): Memory | undefined;
  /** In id order. */
  list(f?: MemoryFilter): Memory[];
  insert(m: Omit<Memory, "id">): Memory;
  update(id: number, patch: Partial<Omit<Memory, "id">>): Memory | undefined;
  delete(id: number): boolean;
  /** Full-text search (textsearch.ts: Turkish letters folded, words matched by their stem), best match first. */
  search(query: string, f?: MemoryFilter, limit?: number): Memory[];
}

export interface Store {
  memories: MemoriesRepo;
  tasks: TasksRepo;
  runs: RunsRepo;
  messages: MessagesRepo;
  projects: Dict<Project>;
  teams: Dict<Team>;
  skills: Dict<Skill>;
  profiles: Dict<Profile>;
  notes: Dict<Note>;
  /** Expired locks (expiresAt <= now) are invisible to get / all. */
  locks: Dict<FileLock>;
  agents: Dict<State["agents"][string]>;
  cursors: { get(agent: string): number; set(agent: string, v: number): void };
  settings: { get(): Settings; set(s: Settings): void };
  /**
   * The whole state in today's State shape, for /api/state and export only: the newest `win.messages` messages and
   * `win.runs` runs, plus every run whose status is "running" even when it is older (in id order). Default PANEL.
   */
  snapshot(win?: HistoryWindow): State;
}

export interface HistoryWindow { messages: number; runs: number }

/** What /api/state sends: today's limits. */
export const PANEL: HistoryWindow = { messages: 1000, runs: 200 };

export interface Backend {
  /** How much history `write` keeps. */
  readonly keep: HistoryWindow;
  read<T>(fn: (st: Store) => T): Promise<T>;
  write<T>(actor: string, role: string | undefined, fn: (st: Store) => T): Promise<T>;
  close(): void;
}
