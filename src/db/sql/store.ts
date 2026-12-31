/**
 * SQLite backend for the Store interface (`<dir>/state.db` via built-in `node:sqlite`).
 * Every contract rule in src/db/api.ts holds identically to the JSON reference backend.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue, SQLOutputValue, StatementSync } from "node:sqlite";
import {
  defaultSettings,
  type FileLock,
  type Interview,
  type Memory,
  type Message,
  type Note,
  type Profile,
  type Project,
  type ProjectGate,
  type RunGate, RunUsage, Budget,
  type Run,
  type Settings,
  type Skill,
  type State,
  type Task,
  type TaskStatus,
  type Team,
  type ChatCard
} from "../../store.js";
import { PANEL, type Backend, type Dict, type HistoryWindow, type MemoryFilter, type MessageQuery, type RunFilter, type Store, type TaskFilter } from "../api.js";
import { collectAppends, flushAppends } from "../appendQueue.js";
import { inTransaction, runInTransaction } from "../guard.js";
import { isBusy, openDatabase } from "./open.js";
import { setLocale } from "../../i18n/index.js";
import { foldText, ftsQuery, matches, queryStems } from "../../textsearch.js";

type Row = Record<string, SQLOutputValue>;

const SQL_KEEP: HistoryWindow = { messages: 10_000, runs: 2_000 };
export const TASK_COLS =
  "id, title, description, status, project, priority, level, model, depends_on, skills, team, attempts_since, triages, triaged_log, assignee, created_by, created_at, updated_at, needs_approval, rework, opinion";
export const RUN_COLS =
  "id, task_id, agent, model, started_at, ended_at, status, workdir, branch, output, pid, kind, engine, project, stopped, base_commit, gate, usage";
export const MSG_COLS = 'id, "from", "to", text, at, project, kind, card';

export function taskParams(id: number, t: Omit<Task, "id">): SQLInputValue[] {
  return [
    id,
    t.title,
    t.description,
    t.status,
    t.project ?? null,
    t.priority ?? null,
    t.level ?? null,
    t.model ?? null,
    t.dependsOn !== undefined ? JSON.stringify(t.dependsOn) : null,
    t.skills !== undefined ? JSON.stringify(t.skills) : null,
    t.team ?? null,
    t.attemptsSince ?? null,
    t.triages ?? null,
    t.triagedLog ?? null,
    t.assignee ?? null,
    t.createdBy,
    t.createdAt,
    t.updatedAt,
    t.needsApproval ? 1 : null,
    t.rework ? JSON.stringify(t.rework) : null,
    t.opinion ? JSON.stringify(t.opinion) : null
  ];
}

export function runParams(id: number, r: Omit<Run, "id">): SQLInputValue[] {
  return [
    id,
    r.taskId,
    r.agent,
    r.model,
    r.startedAt,
    r.endedAt ?? null,
    r.status,
    r.workdir,
    r.branch ?? null,
    r.output,
    r.pid ?? null,
    r.kind ?? null,
    r.engine ?? null,
    r.project ?? null,
    r.stopped === undefined ? null : r.stopped ? 1 : 0,
    r.baseCommit ?? null,
    r.gate ? JSON.stringify(r.gate) : null,
    r.usage ? JSON.stringify(r.usage) : null
  ];
}

export function messageParams(id: number, m: Omit<Message, "id">): SQLInputValue[] {
  return [
    id,
    m.from,
    m.to,
    m.text,
    m.at,
    m.project ?? null,
    m.kind ?? null,
    m.card !== undefined ? JSON.stringify(m.card) : null
  ];
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const has = (o: object, k: string): boolean => Object.hasOwn(o, k);

/**
 * Runs `body` inside BEGIN IMMEDIATE … COMMIT. The process has one connection, so there must be no await between a
 * successful BEGIN and COMMIT (another read/write would start a nested transaction on it): only a busy BEGIN waits,
 * asynchronously and with no transaction open, and is retried for up to 8 s.
 */
async function immediate<T>(db: DatabaseSync, body: () => T): Promise<T> {
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (e) {
      if (!isBusy(e)) throw e;
      if (Date.now() > deadline) throw new Error("Could not lock the shared workspace (busy for 8s). Try again.");
      await sleep(20 + Math.random() * 30);
      continue;
    }
    try {
      const result = body();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch { /* ignore */ }
      throw e;
    }
  }
}

const reqVal = <T extends SQLInputValue>(row: Row, col: string, patch: Record<string, unknown>, k: string): T =>
  has(patch, k) && patch[k] !== undefined ? (patch[k] as T) : (row[col] as T);

const optVal = <T extends SQLInputValue>(row: Row, col: string, patch: Record<string, unknown>, k: string): T | null =>
  has(patch, k) ? ((patch[k] as T | undefined) ?? null) : (row[col] as T | null);

const optJson = (row: Row, col: string, patch: Record<string, unknown>, k: string): string | null =>
  has(patch, k) ? (patch[k] === undefined ? null : JSON.stringify(patch[k])) : (row[col] as string | null);

const optBool = (row: Row, col: string, patch: Record<string, unknown>, k: string): number | null =>
  has(patch, k) ? (patch[k] === undefined ? null : patch[k] ? 1 : 0) : (row[col] as number | null);

function rowToTask(row: Row, log: Task["log"]): Task {
  const out: Task = {
    id: row.id as number,
    title: row.title as string,
    description: row.description as string,
    status: row.status as TaskStatus,
    assignee: (row.assignee as string | null) ?? null,
    createdBy: row.created_by as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    log
  };
  if (row.project !== null) out.project = row.project as string;
  if (row.priority !== null) out.priority = row.priority as Task["priority"];
  if (row.level !== null) out.level = row.level as number;
  if (row.model !== null) out.model = row.model as string;
  if (row.depends_on !== null) out.dependsOn = JSON.parse(row.depends_on as string) as number[];
  if (row.skills !== null) out.skills = JSON.parse(row.skills as string) as string[];
  if (row.team !== null) out.team = row.team as string;
  if (row.attempts_since !== null) out.attemptsSince = row.attempts_since as number;
  if (row.triages !== null) out.triages = row.triages as number;
  if (row.triaged_log !== null) out.triagedLog = row.triaged_log as number;
  if (row.needs_approval) out.needsApproval = true;
  if (row.rework !== null) out.rework = JSON.parse(row.rework as string) as Task["rework"];
  if (row.opinion !== null) out.opinion = JSON.parse(row.opinion as string) as Task["opinion"];
  return out;
}

function rowToRun(row: Row): Run {
  const out: Run = {
    id: row.id as number,
    taskId: row.task_id as number,
    agent: row.agent as string,
    model: row.model as string,
    startedAt: row.started_at as string,
    status: row.status as Run["status"],
    workdir: row.workdir as string,
    output: row.output as string
  };
  if (row.ended_at !== null) out.endedAt = row.ended_at as string;
  if (row.branch !== null) out.branch = row.branch as string;
  if (row.pid !== null) out.pid = row.pid as number;
  if (row.kind !== null) out.kind = row.kind as Run["kind"];
  if (row.engine !== null) out.engine = row.engine as Run["engine"];
  if (row.project !== null) out.project = row.project as string;
  if (row.stopped !== null) out.stopped = (row.stopped as number) !== 0;
  if (row.base_commit !== null) out.baseCommit = row.base_commit as string;
  if (row.gate !== null) out.gate = JSON.parse(row.gate as string) as RunGate;
  if (row.usage !== null) out.usage = JSON.parse(row.usage as string) as RunUsage;
  return out;
}

function rowToMessage(row: Row): Message {
  const out: Message = {
    id: row.id as number,
    from: row.from as string,
    to: row.to as string,
    text: row.text as string,
    at: row.at as string
  };
  if (row.project !== null) out.project = row.project as string;
  if (row.kind !== null) out.kind = row.kind as Message["kind"];
  if (row.card !== null && row.card !== undefined) out.card = JSON.parse(row.card as string) as ChatCard;
  return out;
}

function rowToProject(row: Row): Project {
  const out: Project = {
    name: row.name as string,
    path: row.path as string,
    git: (row.git as number) !== 0
  };
  if (row.brief !== null) out.brief = row.brief as string;
  if (row.conventions !== null) out.conventions = row.conventions as string;
  if (row.plan_status !== null) out.planStatus = row.plan_status as Project["planStatus"];
  if (row.planned_at !== null) out.plannedAt = row.planned_at as string;
  if (row.plan_note !== null) out.planNote = row.plan_note as string;
  if (row.chat_from !== null) out.chatFrom = row.chat_from as number;
  if (row.interview !== null) out.interview = JSON.parse(row.interview as string) as Interview;
  if (row.gate !== null) out.gate = JSON.parse(row.gate as string) as ProjectGate;
  if (row.final_approval) out.finalApproval = true;
  if (row.budget !== null) out.budget = JSON.parse(row.budget as string) as Budget;
  if (row.id !== null) out.id = row.id as string;
  if (row.archived_at !== null) out.archivedAt = row.archived_at as string;
  return out;
}

function rowToTeam(row: Row): Team {
  const out: Team = {
    name: row.name as string,
    skills: JSON.parse(row.skills as string) as string[],
    startAfter: JSON.parse(row.start_after as string) as string[],
    talksTo: JSON.parse(row.talks_to as string) as string[],
    createdAt: row.created_at as string
  };
  if (row.description !== null) out.description = row.description as string;
  if (row.project !== null) out.project = row.project as string;
  if (row.instructions !== null) out.instructions = row.instructions as string;
  if (row.owns_api !== null) out.ownsApi = (row.owns_api as number) !== 0;
  if (row.profile !== null) out.profile = row.profile as string;
  return out;
}

function rowToSkill(row: Row): Skill {
  const out: Skill = {
    name: row.name as string,
    updatedAt: row.updated_at as string,
    global: (row.global as number) !== 0
  };
  if (row.description !== null) out.description = row.description as string;
  if (row.source !== null) out.source = row.source as string;
  if (row.size !== null) out.size = row.size as number;
  if (row.content !== null) out.content = row.content as string;
  if (row.manager !== null) out.manager = (row.manager as number) !== 0;
  if (row.levels !== null) out.levels = JSON.parse(row.levels as string) as number[];
  return out;
}

function rowToProfile(row: Row): Profile {
  const out: Profile = {
    name: row.name as string,
    model: row.model as string,
    mode: row.mode as Profile["mode"],
    enabled: (row.enabled as number) !== 0,
    skills: JSON.parse(row.skills as string) as string[],
    useWorktree: (row.use_worktree as number) !== 0,
    extraInstructions: row.extra_instructions as string,
    createdAt: row.created_at as string
  };
  if (row.project !== null) out.project = row.project as string;
  if (row.last_error !== null) out.lastError = row.last_error as string;
  if (row.paused_until !== null) out.pausedUntil = row.paused_until as number;
  return out;
}

function rowToNote(row: Row): Note {
  return {
    content: row.content as string,
    updatedBy: row.updated_by as string,
    updatedAt: row.updated_at as string
  };
}

function rowToLock(row: Row): FileLock {
  return {
    owner: row.owner as string,
    reason: row.reason as string,
    acquiredAt: row.acquired_at as string,
    expiresAt: row.expires_at as number
  };
}

function rowToAgent(row: Row): State["agents"][string] {
  const out: State["agents"][string] = { lastSeen: row.last_seen as string };
  if (row.role !== null) out.role = row.role as string;
  return out;
}

/** Builds a Store bound to an already-open SQLite database. */
export function createSqlStore(db: DatabaseSync): { store: Store; stmt: (sql: string) => StatementSync; clearStmts: () => void } {
  const stmts = new Map<string, StatementSync>();

  const stmt = (sql: string): StatementSync => {
    let s = stmts.get(sql);
    if (!s) {
      s = db.prepare(sql);
      stmts.set(sql, s);
    }
    return s;
  };

  const getMetaNum = (key: string): number => {
    const row = stmt("SELECT value FROM meta WHERE key = ?").get(key);
    return row ? Number(row.value) : 1;
  };

  const allocId = (key: string): number => {
    const id = getMetaNum(key);
    stmt("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(id + 1));
    return id;
  };

  const getTaskLog = (taskId: number): Task["log"] =>
    stmt('SELECT "by", at, note FROM task_log WHERE task_id = ? ORDER BY seq').all(taskId).map(r => ({
      by: r.by as string,
      at: r.at as string,
      note: r.note as string
    }));

  const getTask = (id: number): Task | undefined => {
    const row = stmt(`SELECT ${TASK_COLS} FROM tasks WHERE id = ?`).get(id);
    return row ? rowToTask(row, getTaskLog(id)) : undefined;
  };

  const getRun = (id: number): Run | undefined => {
    const row = stmt(`SELECT ${RUN_COLS} FROM runs WHERE id = ?`).get(id);
    return row ? rowToRun(row) : undefined;
  };

  const getMessage = (id: number): Message | undefined => {
    const row = stmt(`SELECT ${MSG_COLS} FROM messages WHERE id = ?`).get(id);
    return row ? rowToMessage(row) : undefined;
  };

  const MEM_COLS = "id, project, kind, topic, text, origin, sources, pinned, edited, status, merged_into, target, overrides, created_at, updated_at";
  const rowToMemory = (r: Row): Memory => ({
    id: r.id as number,
    project: r.project as string | null,
    kind: r.kind as Memory["kind"],
    ...(r.topic !== null ? { topic: r.topic as string } : {}),
    text: r.text as string,
    origin: r.origin as Memory["origin"],
    sources: JSON.parse(r.sources as string) as Memory["sources"],
    ...(r.pinned ? { pinned: true } : {}),
    ...(r.edited ? { edited: true } : {}),
    status: r.status as Memory["status"],
    ...(r.merged_into !== null ? { mergedInto: r.merged_into as number } : {}),
    ...(r.target !== null ? { target: JSON.parse(r.target as string) as Memory["target"] } : {}),
    ...(r.overrides !== null ? { overrides: r.overrides as number } : {}),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string
  });
  const memoryParams = (m: Omit<Memory, "id">): SQLInputValue[] => [
    m.project, m.kind, m.topic ?? null, m.text, m.origin, JSON.stringify(m.sources), m.pinned ? 1 : null, m.edited ? 1 : null, m.status,
    m.mergedInto ?? null, m.target ? JSON.stringify(m.target) : null, m.overrides ?? null, m.createdAt, m.updatedAt
  ];
  const memoryIndexText = (m: Pick<Memory, "topic" | "text">) => foldText(`${m.topic ?? ""} ${m.text}`);
  const memoryWhere = (f: MemoryFilter | undefined): { conds: string[]; params: SQLInputValue[] } => {
    const conds: string[] = [], params: SQLInputValue[] = [];
    if (f?.project !== undefined) { conds.push("project IS ?"); params.push(f.project); }
    if (f?.status !== undefined) { conds.push("status = ?"); params.push(f.status); }
    if (f?.kind !== undefined) { conds.push("kind = ?"); params.push(f.kind); }
    if (f?.pinned !== undefined) conds.push(f.pinned ? "pinned = 1" : "pinned IS NULL");
    return { conds, params };
  };
  const memories: Store["memories"] = {
    get(id) {
      const row = stmt(`SELECT ${MEM_COLS} FROM memories WHERE id = ?`).get(id);
      return row ? rowToMemory(row) : undefined;
    },
    list(f) {
      const { conds, params } = memoryWhere(f);
      return stmt(`SELECT ${MEM_COLS} FROM memories${conds.length ? ` WHERE ${conds.join(" AND ")}` : ""} ORDER BY id`).all(...params).map(rowToMemory);
    },
    insert(m) {
      const id = Number(stmt(
        "INSERT INTO memories (project, kind, topic, text, origin, sources, pinned, edited, status, merged_into, target, overrides, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(...memoryParams(m)).lastInsertRowid);
      stmt("INSERT INTO memory_fts (rowid, text) VALUES (?, ?)").run(id, memoryIndexText(m));
      return memories.get(id)!;
    },
    update(id, patch) {
      const cur = memories.get(id);
      if (!cur) return undefined;
      const next: Memory = { ...cur, ...patch, id };
      stmt(
        `UPDATE memories SET project = ?, kind = ?, topic = ?, text = ?, origin = ?, sources = ?, pinned = ?, edited = ?, status = ?, merged_into = ?,
           target = ?, overrides = ?, created_at = ?, updated_at = ? WHERE id = ?`
      ).run(...memoryParams(next), id);
      if (next.text !== cur.text || next.topic !== cur.topic) stmt("UPDATE memory_fts SET text = ? WHERE rowid = ?").run(memoryIndexText(next), id);
      return memories.get(id);
    },
    delete(id) {
      stmt("DELETE FROM memory_fts WHERE rowid = ?").run(id);
      return Number(stmt("DELETE FROM memories WHERE id = ?").run(id).changes) > 0;
    },
    search(query, f, limit = 20) {
      const stems = queryStems(query);
      if (!stems.length) return [];
      const { conds, params } = memoryWhere(f);
      const cols = MEM_COLS.split(", ").map(c => "m." + c).join(", ");
      return stmt(
        `SELECT ${cols} FROM memory_fts JOIN memories m ON m.id = memory_fts.rowid WHERE memory_fts MATCH ?${conds.map(c => " AND m." + c).join("")} ORDER BY memory_fts.rank, m.id DESC LIMIT 200`
      ).all(ftsQuery(stems), ...params).map(rowToMemory).filter(m => matches(stems, memoryIndexText(m))).slice(0, limit);
    }
  };

  const projects: Dict<Project> = {
    get(key) {
      const row = stmt("SELECT name, path, git, brief, conventions, plan_status, planned_at, plan_note, chat_from, interview, gate, final_approval, budget, id, archived_at FROM projects WHERE name = ?").get(key);
      return row ? rowToProject(row) : undefined;
    },
    all() {
      const out: Record<string, Project> = {};
      for (const row of stmt("SELECT name, path, git, brief, conventions, plan_status, planned_at, plan_note, chat_from, interview, gate, final_approval, budget, id, archived_at FROM projects ORDER BY rowid").all()) {
        out[row.name as string] = rowToProject(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO projects (name, path, git, brief, conventions, plan_status, planned_at, plan_note, chat_from, interview, gate, final_approval, budget, id, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           path = excluded.path, git = excluded.git, brief = excluded.brief, conventions = excluded.conventions,
           plan_status = excluded.plan_status, planned_at = excluded.planned_at, plan_note = excluded.plan_note,
           chat_from = excluded.chat_from, interview = excluded.interview, gate = excluded.gate,
           final_approval = excluded.final_approval, budget = excluded.budget, id = excluded.id, archived_at = excluded.archived_at`
      ).run(
        key,
        v.path,
        v.git ? 1 : 0,
        v.brief ?? null,
        v.conventions ?? null,
        v.planStatus ?? null,
        v.plannedAt ?? null,
        v.planNote ?? null,
        v.chatFrom ?? null,
        v.interview !== undefined ? JSON.stringify(v.interview) : null,
        v.gate ? JSON.stringify(v.gate) : null,
        v.finalApproval ? 1 : null,
        v.budget ? JSON.stringify(v.budget) : null,
        v.id ?? null,
        v.archivedAt ?? null
      );
    },
    delete(key) { return Number(stmt("DELETE FROM projects WHERE name = ?").run(key).changes) > 0; }
  };

  const teams: Dict<Team> = {
    get(key) {
      const row = stmt("SELECT name, description, project, skills, instructions, start_after, talks_to, owns_api, created_at, profile FROM teams WHERE name = ?").get(key);
      return row ? rowToTeam(row) : undefined;
    },
    all() {
      const out: Record<string, Team> = {};
      for (const row of stmt("SELECT name, description, project, skills, instructions, start_after, talks_to, owns_api, created_at, profile FROM teams ORDER BY rowid").all()) {
        out[row.name as string] = rowToTeam(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO teams (name, description, project, skills, instructions, start_after, talks_to, owns_api, created_at, profile)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           description = excluded.description, project = excluded.project, skills = excluded.skills,
           instructions = excluded.instructions, start_after = excluded.start_after, talks_to = excluded.talks_to,
           owns_api = excluded.owns_api, created_at = excluded.created_at, profile = excluded.profile`
      ).run(
        key,
        v.description ?? null,
        v.project ?? null,
        JSON.stringify(v.skills),
        v.instructions ?? null,
        JSON.stringify(v.startAfter),
        JSON.stringify(v.talksTo),
        v.ownsApi === undefined ? null : v.ownsApi ? 1 : 0,
        v.createdAt,
        v.profile ?? null
      );
    },
    delete(key) { return Number(stmt("DELETE FROM teams WHERE name = ?").run(key).changes) > 0; }
  };

  const skills: Dict<Skill> = {
    get(key) {
      const row = stmt("SELECT name, description, source, size, content, updated_at, global, manager, levels FROM skills WHERE name = ?").get(key);
      return row ? rowToSkill(row) : undefined;
    },
    all() {
      const out: Record<string, Skill> = {};
      for (const row of stmt("SELECT name, description, source, size, content, updated_at, global, manager, levels FROM skills ORDER BY rowid").all()) {
        out[row.name as string] = rowToSkill(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO skills (name, description, source, size, content, updated_at, global, manager, levels)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           description = excluded.description, source = excluded.source, size = excluded.size,
           content = excluded.content, updated_at = excluded.updated_at, global = excluded.global,
           manager = excluded.manager, levels = excluded.levels`
      ).run(
        key,
        v.description ?? null,
        v.source ?? null,
        v.size ?? null,
        v.content ?? null,
        v.updatedAt,
        v.global ? 1 : 0,
        v.manager === undefined ? null : v.manager ? 1 : 0,
        v.levels !== undefined ? JSON.stringify(v.levels) : null
      );
    },
    delete(key) { return Number(stmt("DELETE FROM skills WHERE name = ?").run(key).changes) > 0; }
  };

  const profiles: Dict<Profile> = {
    get(key) {
      const row = stmt("SELECT name, model, mode, enabled, skills, project, use_worktree, extra_instructions, created_at, last_error, paused_until FROM profiles WHERE name = ?").get(key);
      return row ? rowToProfile(row) : undefined;
    },
    all() {
      const out: Record<string, Profile> = {};
      for (const row of stmt("SELECT name, model, mode, enabled, skills, project, use_worktree, extra_instructions, created_at, last_error, paused_until FROM profiles ORDER BY rowid").all()) {
        out[row.name as string] = rowToProfile(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO profiles (name, model, mode, enabled, skills, project, use_worktree, extra_instructions, created_at, last_error, paused_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           model = excluded.model, mode = excluded.mode, enabled = excluded.enabled, skills = excluded.skills,
           project = excluded.project, use_worktree = excluded.use_worktree, extra_instructions = excluded.extra_instructions,
           created_at = excluded.created_at, last_error = excluded.last_error, paused_until = excluded.paused_until`
      ).run(
        key,
        v.model,
        v.mode,
        v.enabled ? 1 : 0,
        JSON.stringify(v.skills),
        v.project ?? null,
        v.useWorktree ? 1 : 0,
        v.extraInstructions,
        v.createdAt,
        v.lastError ?? null,
        v.pausedUntil ?? null
      );
    },
    delete(key) { return Number(stmt("DELETE FROM profiles WHERE name = ?").run(key).changes) > 0; }
  };

  const notes: Dict<Note> = {
    get(key) {
      const row = stmt("SELECT content, updated_by, updated_at FROM notes WHERE key = ?").get(key);
      return row ? rowToNote(row) : undefined;
    },
    all() {
      const out: Record<string, Note> = {};
      for (const row of stmt("SELECT key, content, updated_by, updated_at FROM notes ORDER BY rowid").all()) {
        out[row.key as string] = rowToNote(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO notes (key, content, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET content = excluded.content, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      ).run(key, v.content, v.updatedBy, v.updatedAt);
    },
    delete(key) { return Number(stmt("DELETE FROM notes WHERE key = ?").run(key).changes) > 0; }
  };

  const locks: Dict<FileLock> = {
    get(key) {
      const row = stmt("SELECT owner, reason, acquired_at, expires_at FROM locks WHERE path = ? AND expires_at > ?").get(key, Date.now());
      return row ? rowToLock(row) : undefined;
    },
    all() {
      const out: Record<string, FileLock> = {};
      for (const row of stmt("SELECT path, owner, reason, acquired_at, expires_at FROM locks WHERE expires_at > ? ORDER BY rowid").all(Date.now())) {
        out[row.path as string] = rowToLock(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO locks (path, owner, reason, acquired_at, expires_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           owner = excluded.owner, reason = excluded.reason, acquired_at = excluded.acquired_at, expires_at = excluded.expires_at`
      ).run(key, v.owner, v.reason, v.acquiredAt, v.expiresAt);
    },
    delete(key) {
      const row = stmt("SELECT expires_at FROM locks WHERE path = ?").get(key);
      if (!row) return false;
      stmt("DELETE FROM locks WHERE path = ?").run(key);
      return (row.expires_at as number) > Date.now();
    }
  };

  const agents: Dict<State["agents"][string]> = {
    get(key) {
      const row = stmt("SELECT last_seen, role FROM agents WHERE name = ?").get(key);
      return row ? rowToAgent(row) : undefined;
    },
    all() {
      const out: Record<string, State["agents"][string]> = {};
      for (const row of stmt("SELECT name, last_seen, role FROM agents ORDER BY rowid").all()) {
        out[row.name as string] = rowToAgent(row);
      }
      return out;
    },
    put(key, v) {
      stmt(
        `INSERT INTO agents (name, last_seen, role) VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET last_seen = excluded.last_seen, role = excluded.role`
      ).run(key, v.lastSeen, v.role ?? null);
    },
    delete(key) { return Number(stmt("DELETE FROM agents WHERE name = ?").run(key).changes) > 0; }
  };

  const cursors = {
    get(agent: string): number {
      const row = stmt("SELECT value FROM cursors WHERE agent = ?").get(agent);
      return row ? (row.value as number) : 0;
    },
    set(agent: string, v: number): void {
      stmt("INSERT INTO cursors (agent, value) VALUES (?, ?) ON CONFLICT(agent) DO UPDATE SET value = excluded.value").run(agent, v);
    }
  };

  const settings = {
    get(): Settings {
      const row = stmt("SELECT json FROM settings WHERE id = 1").get();
      const d = defaultSettings();
      if (!row) { setLocale(d.uiLanguage); return d; }
      const old = (JSON.parse(row.json as string) ?? {}) as Partial<Settings>;
      const s: Settings = { ...d, ...old, team: { ...d.team, ...(old.team ?? {}) }, fallback: { ...d.fallback, ...(old.fallback ?? {}) }, manager: { ...d.manager, ...(old.manager ?? {}) } };
      setLocale(s.uiLanguage); // keeps the server's message language in step with the stored UI language (see src/i18n)
      return s;
    },
    set(s: Settings): void {
      setLocale(s.uiLanguage);
      stmt("INSERT INTO settings (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(JSON.stringify(s));
    }
  };

  const store: Store = {
    tasks: {
      get: getTask,
      list(f?: TaskFilter) {
        const conds: string[] = [];
        const params: SQLInputValue[] = [];
        if (f?.status !== undefined) { conds.push("t.status = ?"); params.push(f.status); }
        if (f?.project !== undefined) { conds.push("t.project = ?"); params.push(f.project); }
        if (f?.assignee !== undefined) {
          if (f.assignee === null) conds.push("t.assignee IS NULL");
          else { conds.push("t.assignee = ?"); params.push(f.assignee); }
        }
        if (f?.team !== undefined) { conds.push("t.team = ?"); params.push(f.team); }
        const where = conds.length ? ` WHERE ${conds.join(" AND ")}` : "";
        const rows = stmt(`SELECT ${TASK_COLS} FROM tasks t${where} ORDER BY t.id`).all(...params);
        if (!rows.length) return [];

        const logRows = conds.length
          ? stmt(`SELECT l.task_id, l."by", l.at, l.note FROM task_log l JOIN tasks t ON t.id = l.task_id${where} ORDER BY l.task_id, l.seq`).all(...params)
          : stmt('SELECT task_id, "by", at, note FROM task_log ORDER BY task_id, seq').all();
        const byTask = new Map<number, Task["log"]>();
        for (const lr of logRows) {
          const tid = lr.task_id as number;
          let list = byTask.get(tid);
          if (!list) { list = []; byTask.set(tid, list); }
          list.push({ by: lr.by as string, at: lr.at as string, note: lr.note as string });
        }
        return rows.map(r => rowToTask(r, byTask.get(r.id as number) ?? []));
      },
      insert(t) {
        const id = allocId("nextTaskId");
        stmt(
          `INSERT INTO tasks (${TASK_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(...taskParams(id, t));
        if (t.log.length) {
          const insLog = stmt('INSERT INTO task_log (task_id, seq, "by", at, note) VALUES (?, ?, ?, ?, ?)');
          for (let i = 0; i < t.log.length; i++) {
            const e = t.log[i]!;
            insLog.run(id, i, e.by, e.at, e.note);
          }
        }
        return getTask(id)!;
      },
      update(id, patch) {
        const row = stmt(`SELECT ${TASK_COLS} FROM tasks WHERE id = ?`).get(id);
        if (!row) return undefined;
        const p = patch as Record<string, unknown>;
        stmt(
          `UPDATE tasks SET
             title = ?, description = ?, status = ?, project = ?, priority = ?, level = ?, model = ?,
             depends_on = ?, skills = ?, team = ?, attempts_since = ?, triages = ?, triaged_log = ?,
             assignee = ?, created_by = ?, created_at = ?, updated_at = ?, needs_approval = ?, rework = ?, opinion = ?
           WHERE id = ?`
        ).run(
          reqVal<string>(row, "title", p, "title"),
          reqVal<string>(row, "description", p, "description"),
          reqVal<string>(row, "status", p, "status"),
          optVal<string>(row, "project", p, "project"),
          optVal<string>(row, "priority", p, "priority"),
          optVal<number>(row, "level", p, "level"),
          optVal<string>(row, "model", p, "model"),
          optJson(row, "depends_on", p, "dependsOn"),
          optJson(row, "skills", p, "skills"),
          optVal<string>(row, "team", p, "team"),
          optVal<number>(row, "attempts_since", p, "attemptsSince"),
          optVal<number>(row, "triages", p, "triages"),
          optVal<number>(row, "triaged_log", p, "triagedLog"),
          optVal<string>(row, "assignee", p, "assignee"),
          reqVal<string>(row, "created_by", p, "createdBy"),
          reqVal<string>(row, "created_at", p, "createdAt"),
          reqVal<string>(row, "updated_at", p, "updatedAt"),
          optBool(row, "needs_approval", p, "needsApproval") || null,
          optJson(row, "rework", p, "rework"),
          optJson(row, "opinion", p, "opinion"),
          id
        );
        return getTask(id);
      },
      addLog(id, e) {
        if (!stmt("SELECT 1 FROM tasks WHERE id = ?").get(id)) return;
        stmt(
          'INSERT INTO task_log (task_id, seq, "by", at, note) VALUES (?, COALESCE((SELECT MAX(seq) + 1 FROM task_log WHERE task_id = ?), 0), ?, ?, ?)'
        ).run(id, id, e.by, e.at, e.note);
      },
      delete(id) {
        if (Number(stmt("DELETE FROM tasks WHERE id = ?").run(id).changes) === 0) return false;
        const depRows = stmt("SELECT id, depends_on FROM tasks WHERE depends_on IS NOT NULL").all();
        const updDep = stmt("UPDATE tasks SET depends_on = ? WHERE id = ?");
        for (const r of depRows) {
          const deps = JSON.parse(r.depends_on as string) as number[];
          if (!deps.includes(id)) continue;
          const next = deps.filter(d => d !== id);
          updDep.run(next.length ? JSON.stringify(next) : null, r.id as number);
        }
        return true;
      }
    },

    runs: {
      get: getRun,
      list(f?: RunFilter) {
        const conds: string[] = [];
        const params: SQLInputValue[] = [];
        if (f?.kind !== undefined) { conds.push("kind = ?"); params.push(f.kind); }
        if (f?.taskId !== undefined) { conds.push("task_id = ?"); params.push(f.taskId); }
        if (f?.project !== undefined) { conds.push("project = ?"); params.push(f.project); }
        if (f?.status !== undefined) { conds.push("status = ?"); params.push(f.status); }
        const where = conds.length ? ` WHERE ${conds.join(" AND ")}` : "";
        return stmt(`SELECT ${RUN_COLS} FROM runs${where} ORDER BY id`).all(...params).map(rowToRun);
      },
      insert(r) {
        const id = allocId("nextRunId");
        stmt(
          `INSERT INTO runs (${RUN_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(...runParams(id, r));
        return getRun(id)!;
      },
      update(id, patch) {
        const row = stmt(`SELECT ${RUN_COLS} FROM runs WHERE id = ?`).get(id);
        if (!row) return undefined;
        const p = patch as Record<string, unknown>;
        stmt(
          `UPDATE runs SET
             task_id = ?, agent = ?, model = ?, started_at = ?, ended_at = ?, status = ?,
             workdir = ?, branch = ?, output = ?, pid = ?, kind = ?, engine = ?, project = ?,
             stopped = ?, base_commit = ?, gate = ?, usage = ?
           WHERE id = ?`
        ).run(
          reqVal<number>(row, "task_id", p, "taskId"),
          reqVal<string>(row, "agent", p, "agent"),
          reqVal<string>(row, "model", p, "model"),
          reqVal<string>(row, "started_at", p, "startedAt"),
          optVal<string>(row, "ended_at", p, "endedAt"),
          reqVal<string>(row, "status", p, "status"),
          reqVal<string>(row, "workdir", p, "workdir"),
          optVal<string>(row, "branch", p, "branch"),
          reqVal<string>(row, "output", p, "output"),
          optVal<number>(row, "pid", p, "pid"),
          optVal<string>(row, "kind", p, "kind"),
          optVal<string>(row, "engine", p, "engine"),
          optVal<string>(row, "project", p, "project"),
          optBool(row, "stopped", p, "stopped"),
          optVal<string>(row, "base_commit", p, "baseCommit"),
          optJson(row, "gate", p, "gate"),
          optJson(row, "usage", p, "usage"),
          id
        );
        return getRun(id);
      },
      spend(since) {
        return stmt(
          `SELECT project, SUM(COALESCE(json_extract(usage, '$.costUsd'), 0)) AS usd, SUM(COALESCE(json_extract(usage, '$.tokens'), 0)) AS tokens
           FROM runs WHERE usage IS NOT NULL AND started_at >= ? GROUP BY project ORDER BY project`
        ).all(since).map(r => ({ project: (r.project as string | null) ?? null, usd: Number(r.usd), tokens: Number(r.tokens) }));
      },
      attempts(taskId, sinceRunId) {
        const row = stmt(
          "SELECT COUNT(*) AS n FROM runs WHERE kind = 'worker' AND task_id = ? AND (stopped IS NULL OR stopped = 0) AND id >= ?"
        ).get(taskId, sinceRunId);
        return Number(row?.n ?? 0);
      },
      lastWorkerOutput(taskId) {
        const row = stmt(
          `SELECT ${RUN_COLS} FROM runs WHERE kind = 'worker' AND task_id = ? AND output != '' ORDER BY id DESC LIMIT 1`
        ).get(taskId);
        return row ? rowToRun(row) : undefined;
      },
      nextId() { return getMetaNum("nextRunId"); }
    },

    messages: {
      insert(m) {
        const id = allocId("nextMessageId");
        stmt(`INSERT INTO messages (${MSG_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(...messageParams(id, m));
        return getMessage(id)!;
      },
      update(id, patch) {
        const row = stmt(`SELECT ${MSG_COLS} FROM messages WHERE id = ?`).get(id);
        if (!row) return undefined;
        const p = patch as Record<string, unknown>;
        stmt('UPDATE messages SET "from" = ?, "to" = ?, text = ?, at = ?, project = ?, kind = ?, card = ? WHERE id = ?').run(
          reqVal<string>(row, "from", p, "from"),
          reqVal<string>(row, "to", p, "to"),
          reqVal<string>(row, "text", p, "text"),
          reqVal<string>(row, "at", p, "at"),
          optVal<string>(row, "project", p, "project"),
          optVal<string>(row, "kind", p, "kind"),
          optJson(row, "card", p, "card"),
          id
        );
        return getMessage(id);
      },
      query(q?: MessageQuery) {
        if (q?.last !== undefined && q.last <= 0) return [];
        if (q?.toAny !== undefined && q.toAny.length === 0) return [];

        const conds: string[] = [];
        const params: SQLInputValue[] = [];
        if (q?.conversation !== undefined) {
          if (q.conversation === null) conds.push("project IS NULL");
          else { conds.push("project = ?"); params.push(q.conversation); }
        }
        if (q?.visibleTo !== undefined) { conds.push("(project IS NULL OR project = ?)"); params.push(q.visibleTo); }
        if (q?.afterId !== undefined) { conds.push("id > ?"); params.push(q.afterId); }
        if (q?.minId !== undefined) { conds.push("id >= ?"); params.push(q.minId); }
        if (q?.toAny !== undefined) {
          conds.push(`"to" IN (${q.toAny.map(() => "?").join(", ")})`);
          params.push(...q.toAny);
        }
        if (q?.from !== undefined) { conds.push('"from" = ?'); params.push(q.from); }
        if (q?.notFrom !== undefined) { conds.push('"from" != ?'); params.push(q.notFrom); }
        if (q?.involving !== undefined) {
          conds.push('("to" = \'all\' OR "to" = ? OR "from" = ?)');
          params.push(q.involving, q.involving);
        }
        if (q?.kind !== undefined) { conds.push("kind = ?"); params.push(q.kind); }

        const where = conds.length ? ` WHERE ${conds.join(" AND ")}` : "";
        if (q?.last !== undefined && Number.isFinite(q.last)) {
          const rows = stmt(`SELECT ${MSG_COLS} FROM messages${where} ORDER BY id DESC LIMIT ?`).all(...params, Math.floor(q.last));
          rows.reverse();
          return rows.map(rowToMessage);
        }
        return stmt(`SELECT ${MSG_COLS} FROM messages${where} ORDER BY id`).all(...params).map(rowToMessage);
      },
      nextId() { return getMetaNum("nextMessageId"); }
    },

    memories,
    projects,
    teams,
    skills,
    profiles,
    notes,
    locks,
    agents,
    cursors,
    settings,

    snapshot(win: HistoryWindow = PANEL): State {
      let messages: Message[];
      if (win.messages <= 0) {
        messages = [];
      } else if (!Number.isFinite(win.messages)) {
        messages = stmt(`SELECT ${MSG_COLS} FROM messages ORDER BY id`).all().map(rowToMessage);
      } else {
        const rows = stmt(`SELECT ${MSG_COLS} FROM messages ORDER BY id DESC LIMIT ?`).all(Math.floor(win.messages));
        rows.reverse();
        messages = rows.map(rowToMessage);
      }

      let runs: Run[];
      if (!Number.isFinite(win.runs)) {
        runs = stmt(`SELECT ${RUN_COLS} FROM runs ORDER BY id`).all().map(rowToRun);
      } else if (win.runs <= 0) {
        runs = stmt(`SELECT ${RUN_COLS} FROM runs WHERE status = 'running' ORDER BY id`).all().map(rowToRun);
      } else {
        runs = stmt(
          `SELECT ${RUN_COLS} FROM runs WHERE status = 'running' OR id IN (SELECT id FROM runs ORDER BY id DESC LIMIT ?) ORDER BY id`
        ).all(Math.floor(win.runs)).map(rowToRun);
      }

      const cursorMap: Record<string, number> = {};
      for (const row of stmt("SELECT agent, value FROM cursors ORDER BY rowid").all()) {
        cursorMap[row.agent as string] = row.value as number;
      }

      return {
        nextMessageId: getMetaNum("nextMessageId"),
        nextTaskId: getMetaNum("nextTaskId"),
        messages,
        tasks: store.tasks.list(),
        notes: notes.all(),
        locks: locks.all(),
        agents: agents.all(),
        cursors: cursorMap,
        profiles: profiles.all(),
        skills: skills.all(),
        projects: projects.all(),
        teams: teams.all(),
        runs,
        nextRunId: getMetaNum("nextRunId"),
        settings: settings.get()
      };
    }
  };

  return { store, stmt, clearStmts: () => stmts.clear() };
}

/** Opens the SQLite backend stored in `<dir>/state.db`, creating `dir` if missing. */
export function openSql(dir: string): Backend {
  mkdirSync(dir, { recursive: true });
  const db = openDatabase(path.join(dir, "state.db"));
  const { store, stmt, clearStmts } = createSqlStore(db);
  store.settings.get(); // sets the server message language (settings.uiLanguage) before the first t()

  const trimTable = (table: "messages" | "runs", limit: number): void => {
    stmt(`DELETE FROM ${table} WHERE id <= (SELECT MAX(id) FROM ${table}) - ?`).run(limit);
  };

  return {
    keep: SQL_KEEP,
    async read<T>(fn: (st: Store) => T): Promise<T> {
      if (inTransaction()) throw new Error("nested state transaction");
      db.exec("BEGIN");
      try {
        const result = runInTransaction(() => fn(store));
        db.exec("COMMIT");
        return result;
      } catch (e) {
        try { db.exec("ROLLBACK"); } catch { /* ignore */ }
        throw e;
      }
    },
    async write<T>(actor: string, role: string | undefined, fn: (st: Store) => T): Promise<T> {
      if (inTransaction()) throw new Error("nested state transaction");
      const out = await immediate(db, () => {
        stmt("DELETE FROM locks WHERE expires_at <= ?").run(Date.now());
        stmt(
          "INSERT INTO agents (name, last_seen, role) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET last_seen = excluded.last_seen, role = excluded.role"
        ).run(actor, new Date().toISOString(), role ? role : null);
        const r = runInTransaction(() => collectAppends(() => fn(store)));
        trimTable("messages", SQL_KEEP.messages);
        trimTable("runs", SQL_KEEP.runs);
        return r;
      });
      await flushAppends(out.items);
      return out.result;
    },
    close() {
      clearStmts();
      try { db.close(); } catch { /* ignore */ }
    }
  };
}
