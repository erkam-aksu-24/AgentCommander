/**
 * Migration tests: state.json -> state.db (src/db/migrate.ts) and the way back (exportState).
 * The rules come from the design, section 7. Each case runs on its own temp folder; the real COLLAB_DIR is never touched.
 * Do not weaken a case to make the implementation pass.
 */
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseLegacy } from "../src/db/legacy.js";
import { exportState, migrateIfNeeded } from "../src/db/migrate.js";
import { openSql } from "../src/db/sql/store.js";
import { SCHEMA_VERSION } from "../src/db/sql/schema.js";
import { defaultSettings, type State } from "../src/store.js";

const T0 = "2026-11-20T10:00:00.000Z";
const FUTURE = Date.now() + 3_600_000;
const ALL = { messages: Number.MAX_SAFE_INTEGER, runs: Number.MAX_SAFE_INTEGER };
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** A legacy state.json covering every record type, optional fields and the old formats parseLegacy converts. */
function legacySource(): Record<string, unknown> {
  return {
    nextMessageId: 6, nextTaskId: 5, nextRunId: 4,
    messages: [
      { id: 1, from: "you", to: "manager", text: "genel", at: T0 },
      { id: 3, from: "manager", to: "all", text: "proje cevabı", at: T0, project: "p", kind: "chat" },
      { id: 5, from: "w", to: "ag", text: "çok satır\nikinci", at: T0 }
    ],
    tasks: [
      { id: 1, title: "A", description: "", status: "done", assignee: null, createdBy: "you", createdAt: T0, updatedAt: T0, log: [] },
      { id: 2, title: "B", description: "d", status: "in_progress", assignee: "agy-1", createdBy: "manager", createdAt: T0, updatedAt: T0,
        project: "p", priority: "high", level: 3, model: "claude:opus-high", dependsOn: [1], skills: ["s1"], team: "api",
        attemptsSince: 2, triages: 1, triagedLog: 2, needsApproval: true, log: [{ by: "x", at: T0, note: "bir" }, { by: "y", at: T0, note: "iki" }] },
      { id: 4, title: "Old", description: "", status: "todo", assignee: null, createdBy: "t", createdAt: T0, updatedAt: T0, log: [], difficulty: "hard" }
    ],
    notes: { "manager/hafiza": { content: "not", updatedBy: "manager", updatedAt: T0 } },
    locks: {
      "src/a.ts": { owner: "agy-1", reason: "edit", acquiredAt: T0, expiresAt: FUTURE },
      "src/old.ts": { owner: "agy-1", reason: "", acquiredAt: T0, expiresAt: 1 }
    },
    agents: { you: { lastSeen: T0, role: "human" }, "agy-1": { lastSeen: T0 } },
    cursors: { "agy-1": 3 },
    profiles: {
      ide: { name: "ide", model: "m", mode: "manual", enabled: true, skills: ["s1"], useWorktree: false, extraInstructions: "", createdAt: T0, project: "p", pausedUntil: 5 },
      auto: { name: "auto", model: "m", mode: "auto", enabled: true, skills: [], useWorktree: false, extraInstructions: "", createdAt: T0 }
    },
    skills: {
      s1: { name: "s1", global: false, updatedAt: T0, size: 10, description: "d", source: "claude", levels: [1, 3], manager: true },
      old: { name: "old", global: true, updatedAt: T0, content: "legacy body" }
    },
    projects: {
      p: { name: "p", path: "C:/p", git: true, brief: "b", conventions: "c", planStatus: "ready", plannedAt: T0, planNote: "n", chatFrom: 3,
        interview: { status: "asking", turns: [{ questions: [{ id: "q1", header: "H", text: "T", multi: false, options: [{ label: "a", recommended: true }, { label: "b" }] }] }], startedAt: T0, updatedAt: T0 } },
      q: { name: "q", path: "C:/q", git: false }
    },
    teams: {
      api: { name: "api", skills: ["s1"], startAfter: [], talksTo: ["web"], ownsApi: true, createdAt: T0, project: "p", instructions: "REST", description: "d" },
      web: { name: "web", skills: [], startAfter: ["api"], talksTo: [], createdAt: T0 }
    },
    runs: [
      { id: 1, taskId: 2, agent: "agy-1", model: "agy:m", startedAt: T0, endedAt: T0, status: "ok", workdir: "C:/w", output: "çıktı", kind: "worker", engine: "agy", project: "p", branch: "b", baseCommit: "abc", stopped: true },
      { id: 3, taskId: 0, agent: "manager", model: "claude:opus", startedAt: T0, status: "running", workdir: "", output: "", kind: "plan", pid: 42 }
    ],
    settings: { routing: { simple: "agy-s", medium: "agy-m", hard: "agy-h", orchestrate: "agy-o" }, skipPermissions: true, parallel: 3, chatKindMigrated: true, managerFigma: true, sandboxAllow: ["read_url(x)"] }
  };
}

/** What the migrated database must contain: today's load() conversions, minus expired locks (they were never visible). */
function expectedFrom(text: string): State {
  const s = parseLegacy(text);
  for (const [k, l] of Object.entries(s.locks)) if (l.expiresAt <= Date.now()) delete s.locks[k];
  return s;
}

const snapshotOf = async (dir: string): Promise<State> => {
  const b = openSql(dir);
  try { return await b.read(st => st.snapshot(ALL)); } finally { b.close(); }
};
const backups = (dir: string) => readdirSync(dir).filter(f => /^state\.backup-\d{8}-\d{6}-pre-sqlite\.json$/.test(f));

type Case = (dir: string) => Promise<void>;
const cases: [string, Case][] = [];
const it = (name: string, fn: Case) => { cases.push([name, fn]); };

it("an empty folder starts fresh, then is ready", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  assert.ok(existsSync(path.join(dir, "state.db")));
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  assert.equal(await migrateIfNeeded(dir, "mcp"), "ready");
  assert.equal(existsSync(path.join(dir, "state.json")), false);
});

it("mcp may start fresh in an empty folder", async dir => {
  assert.equal(await migrateIfNeeded(dir, "mcp"), "fresh");
});

it("round trip equals source", async dir => {
  const text = JSON.stringify(legacySource(), null, 2);
  writeFileSync(path.join(dir, "state.json"), text);
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "migrated");
  assert.deepEqual(await snapshotOf(dir), expectedFrom(text));
});

it("backup hash matches and state.json becomes the note", async dir => {
  const text = JSON.stringify(legacySource(), null, 2);
  writeFileSync(path.join(dir, "state.json"), text);
  await migrateIfNeeded(dir, "dashboard");
  const b = backups(dir);
  assert.equal(b.length, 1);
  assert.equal(sha(readFileSync(path.join(dir, b[0]!))), sha(text));
  const note = readFileSync(path.join(dir, "state.json"), "utf8");
  assert.ok(note.includes("state.db") && note.includes(b[0]!), "the note names the database and the backup");
  assert.throws(() => JSON.parse(note));
  assert.equal(existsSync(path.join(dir, "state.db.tmp")), false);
});

it("old load() throws on the note", async dir => {
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(legacySource()));
  await migrateIfNeeded(dir, "dashboard");
  assert.throws(() => parseLegacy(readFileSync(path.join(dir, "state.json"), "utf8")), /state\.json is unreadable/);
});

it("unknown field aborts and leaves state.json untouched", async dir => {
  const src = legacySource();
  (src.tasks as Record<string, unknown>[])[0]!.surprise = 1;
  const text = JSON.stringify(src);
  writeFileSync(path.join(dir, "state.json"), text);
  await assert.rejects(migrateIfNeeded(dir, "dashboard"));
  assert.equal(readFileSync(path.join(dir, "state.json"), "utf8"), text);
  assert.equal(existsSync(path.join(dir, "state.db")), false);
  assert.equal(backups(dir).length, 0);
});

it("mcp refuses to migrate", async dir => {
  const text = JSON.stringify(legacySource());
  writeFileSync(path.join(dir, "state.json"), text);
  await assert.rejects(migrateIfNeeded(dir, "mcp"), /Paneli bir kez açın/);
  assert.equal(readFileSync(path.join(dir, "state.json"), "utf8"), text);
  assert.equal(existsSync(path.join(dir, "state.db")), false);
});

it("resume after crash between rename and note", async dir => {
  const text = JSON.stringify(legacySource(), null, 2);
  writeFileSync(path.join(dir, "state.json"), text);
  await migrateIfNeeded(dir, "dashboard");
  const before = await snapshotOf(dir);
  writeFileSync(path.join(dir, "state.json"), text); // the crash left a readable state.json next to state.db
  assert.equal(await migrateIfNeeded(dir, "mcp"), "ready", "the database wins; mcp leaves the json alone");
  assert.equal(readFileSync(path.join(dir, "state.json"), "utf8"), text);
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "resumed");
  assert.throws(() => JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")));
  assert.ok(backups(dir).length >= 1);
  assert.ok(backups(dir).some(f => sha(readFileSync(path.join(dir, f))) === sha(text)));
  assert.deepEqual(await snapshotOf(dir), before, "the database is not changed by the resume");
});

it("note without db is an error", async dir => {
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(legacySource()));
  await migrateIfNeeded(dir, "dashboard");
  rmSync(path.join(dir, "state.db"));
  for (const f of readdirSync(dir)) if (f.startsWith("state.db-")) rmSync(path.join(dir, f)); // -wal / -shm
  await assert.rejects(migrateIfNeeded(dir, "dashboard"));
  await assert.rejects(migrateIfNeeded(dir, "mcp"));
  assert.equal(existsSync(path.join(dir, "state.db")), false, "never silently starts empty");
});

it("a stale wal next to a missing db is moved aside", async dir => {
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(legacySource()));
  writeFileSync(path.join(dir, "state.db-wal"), "garbage from an older database");
  writeFileSync(path.join(dir, "state.db-shm"), "garbage");
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "migrated");
  assert.ok(readdirSync(dir).some(f => f.startsWith("state.db-wal.stale")), "the old wal is kept under another name");
  assert.equal((await snapshotOf(dir)).tasks.length, 3, "the new database is intact");
});

it("settings missing in the database read as defaults", async dir => {
  await migrateIfNeeded(dir, "dashboard");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.prepare("INSERT INTO settings (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(JSON.stringify({ parallel: 5, team: { "2": { engine: "claude", model: "sonnet" } } }));
  db.close();
  const s = (await snapshotOf(dir)).settings;
  const d = defaultSettings();
  assert.equal(s.parallel, 5);
  assert.deepEqual(s.team["2"], { engine: "claude", model: "sonnet" });
  assert.deepEqual(s.team["1"], d.team["1"]);
  assert.deepEqual(s.manager, d.manager);
  assert.equal(s.language, d.language);
});

it("a version 1 database is upgraded in place: messages are kept and cards are stored", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE messages DROP COLUMN card; ALTER TABLE tasks DROP COLUMN needs_approval; ALTER TABLE projects DROP COLUMN gate; ALTER TABLE runs DROP COLUMN gate; ALTER TABLE tasks DROP COLUMN rework; ALTER TABLE tasks DROP COLUMN opinion; ALTER TABLE projects DROP COLUMN final_approval; ALTER TABLE runs DROP COLUMN usage; ALTER TABLE projects DROP COLUMN budget; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 1;");
  db.exec(`INSERT INTO messages (id, "from", "to", text, at) VALUES (1, 'you', 'manager', 'eski', '${T0}'); INSERT OR REPLACE INTO meta (key, value) VALUES ('nextMessageId', '2');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const card = { type: "questions" as const, questions: [{ id: "a", header: "H", text: "T", multi: false, options: [{ label: "x" }, { label: "y" }] }] };
    const id = await b.write("t", undefined, st => st.messages.insert({ from: "manager", to: "all", text: "q", at: T0, card }).id);
    await b.read(st => {
      const all = st.messages.query();
      assert.equal(all[0]!.text, "eski");
      assert.equal("card" in all[0]!, false);
      assert.deepEqual(all.find(m => m.id === id)!.card, card);
    });
  } finally { b.close(); }
  const check = new DatabaseSync(path.join(dir, "state.db"));
  assert.equal((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  check.close();
});

it("a version 2 database is upgraded in place: tasks are kept and needsApproval is stored", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE tasks DROP COLUMN needs_approval; ALTER TABLE projects DROP COLUMN gate; ALTER TABLE runs DROP COLUMN gate; ALTER TABLE tasks DROP COLUMN rework; ALTER TABLE tasks DROP COLUMN opinion; ALTER TABLE projects DROP COLUMN final_approval; ALTER TABLE runs DROP COLUMN usage; ALTER TABLE projects DROP COLUMN budget; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 2;");
  db.exec(`INSERT INTO tasks (id, title, description, status, created_by, created_at, updated_at) VALUES (1, 'eski', '', 'todo', 'you', '${T0}', '${T0}'); INSERT OR REPLACE INTO meta (key, value) VALUES ('nextTaskId', '2');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const id = await b.write("t", undefined, st => st.tasks.insert({ title: "yeni", description: "", status: "todo", assignee: null, createdBy: "w", createdAt: T0, updatedAt: T0, log: [], needsApproval: true }).id);
    await b.read(st => {
      assert.equal("needsApproval" in st.tasks.get(1)!, false);
      assert.equal(st.tasks.get(id)!.needsApproval, true);
    });
  } finally { b.close(); }
  const check = new DatabaseSync(path.join(dir, "state.db"));
  assert.equal((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  check.close();
});

it("a version 3 database is upgraded in place: projects are kept, gate settings and results are stored", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE projects DROP COLUMN gate; ALTER TABLE runs DROP COLUMN gate; ALTER TABLE tasks DROP COLUMN rework; ALTER TABLE tasks DROP COLUMN opinion; ALTER TABLE projects DROP COLUMN final_approval; ALTER TABLE runs DROP COLUMN usage; ALTER TABLE projects DROP COLUMN budget; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 3;");
  db.exec("INSERT INTO projects (name, path, git) VALUES ('eski', '/x', 1);");
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const gate = { enabled: true, commands: ["npm test"] };
    const failed = { status: "failed" as const, command: "npm test", output: "x", steps: [{ command: "npm test", ok: false, ms: 5 }] };
    const id = await b.write("t", undefined, st => {
      assert.equal("gate" in st.projects.get("eski")!, false, "off for existing projects");
      st.projects.put("eski", { ...st.projects.get("eski")!, gate });
      const r = st.runs.insert({ taskId: 1, agent: "w", model: "m", startedAt: T0, status: "running", workdir: "", output: "" });
      st.runs.update(r.id, { gate: failed });
      st.runs.update(r.id, { status: "error" }); // an unrelated patch keeps the result
      return r.id;
    });
    await b.read(st => {
      assert.deepEqual(st.projects.get("eski")!.gate, gate);
      assert.deepEqual(st.runs.get(id)!.gate, failed);
    });
  } finally { b.close(); }
});

it("a version 4 database is upgraded in place: tasks and projects are kept, review data is stored", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE tasks DROP COLUMN rework; ALTER TABLE tasks DROP COLUMN opinion; ALTER TABLE projects DROP COLUMN final_approval; ALTER TABLE runs DROP COLUMN usage; ALTER TABLE projects DROP COLUMN budget; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 4;");
  db.exec(`INSERT INTO projects (name, path, git) VALUES ('eski', '/x', 1); INSERT INTO tasks (id, title, description, status, created_by, created_at, updated_at) VALUES (1, 'eski', '', 'review', 'you', '${T0}', '${T0}'); INSERT OR REPLACE INTO meta (key, value) VALUES ('nextTaskId', '2');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const rework = { runId: 3, by: "you", note: "n", comments: [{ file: "a.ts", line: 2, side: "new" as const, code: "x", text: "y" }] };
    const opinion = { runId: 3, by: "manager", at: T0, note: "iyi" };
    await b.write("t", undefined, st => {
      assert.equal("finalApproval" in st.projects.get("eski")!, false, "off for existing projects");
      assert.equal("rework" in st.tasks.get(1)!, false);
      st.projects.put("eski", { ...st.projects.get("eski")!, finalApproval: true });
      st.tasks.update(1, { rework, opinion });
      st.tasks.update(1, { status: "todo" }); // an unrelated patch keeps them
    });
    await b.read(st => {
      assert.equal(st.projects.get("eski")!.finalApproval, true);
      assert.deepEqual(st.tasks.get(1)!.rework, rework);
      assert.deepEqual(st.tasks.get(1)!.opinion, opinion);
    });
    await b.write("t", undefined, st => { st.tasks.update(1, { rework: undefined }); });
    await b.read(st => { assert.equal("rework" in st.tasks.get(1)!, false); });
  } finally { b.close(); }
});

it("a version 5 database is upgraded in place: runs and projects are kept, usage and budgets are stored", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE runs DROP COLUMN usage; ALTER TABLE projects DROP COLUMN budget; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 5;");
  db.exec(`INSERT INTO projects (name, path, git) VALUES ('eski', '/x', 1); INSERT INTO runs (id, task_id, agent, model, started_at, status, workdir, output, project) VALUES (1, 1, 'w', 'claude:sonnet', '${T0}', 'ok', '/x', '', 'eski'); INSERT OR REPLACE INTO meta (key, value) VALUES ('nextRunId', '2');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const usage = { tokens: 1200, input: 1000, output: 200, cacheRead: 5000, cacheWrite: 0, costUsd: 0.25 };
    await b.write("t", undefined, st => {
      assert.equal("budget" in st.projects.get("eski")!, false, "no budget for existing projects");
      assert.equal("usage" in st.runs.get(1)!, false);
      assert.deepEqual(st.runs.spend("1970-01-01T00:00:00.000Z"), []);
      st.projects.put("eski", { ...st.projects.get("eski")!, budget: { usd: 2 } });
      st.runs.update(1, { usage });
      st.runs.update(1, { output: "x" }); // an unrelated patch keeps it
    });
    await b.read(st => {
      assert.deepEqual(st.projects.get("eski")!.budget, { usd: 2 });
      assert.deepEqual(st.runs.get(1)!.usage, usage);
      assert.deepEqual(st.runs.spend(T0), [{ project: "eski", usd: 0.25, tokens: 1200 }]);
      assert.deepEqual(st.runs.spend(new Date(Date.parse(T0) + 1).toISOString()), []);
    });
  } finally { b.close(); }
});

it("a version 6 database is upgraded in place: teams are kept and can get a profile", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE teams DROP COLUMN profile; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 6;");
  db.exec(`INSERT INTO teams (name, skills, start_after, talks_to, created_at) VALUES ('eski', '["x"]', '[]', '[]', '${T0}');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    await b.write("t", undefined, st => {
      const team = st.teams.get("eski")!;
      assert.equal("profile" in team, false);
      st.teams.put("eski", { ...team, profile: "titiz" });
    });
    await b.read(st => { assert.deepEqual(st.teams.get("eski"), { name: "eski", skills: ["x"], startAfter: [], talksTo: [], createdAt: T0, profile: "titiz" }); });
  } finally { b.close(); }
});

it("a version 7 database is upgraded in place: projects are kept, memory records can be stored and found", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE projects DROP COLUMN id; DROP TABLE memories; DROP TABLE memory_fts; PRAGMA user_version = 7;");
  db.exec("INSERT INTO projects (name, path, git) VALUES ('eski', '/x', 1);");
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    await b.write("t", undefined, st => {
      assert.equal("id" in st.projects.get("eski")!, false);
      st.projects.put("eski", { ...st.projects.get("eski")!, id: "abc" });
      st.memories.insert({ project: "abc", kind: "decision", text: "Kapı varsayılan kapalı", origin: "user", sources: [{ type: "message", id: 1 }], status: "active", createdAt: T0, updatedAt: T0 });
    });
    await b.read(st => {
      assert.equal(st.projects.get("eski")!.id, "abc");
      assert.equal(st.memories.search("kapi", { project: "abc" }).length, 1);
    });
  } finally { b.close(); }
});

it("a version 8 database is upgraded in place: projects are kept, one can be archived", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec("ALTER TABLE projects DROP COLUMN archived_at; ALTER TABLE memories DROP COLUMN target; ALTER TABLE memories DROP COLUMN overrides; PRAGMA user_version = 8;");
  db.exec("INSERT INTO projects (name, path, git) VALUES ('eski', '/x', 1);");
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    await b.write("t", undefined, st => {
      assert.equal("archivedAt" in st.projects.get("eski")!, false);
      st.projects.put("eski", { ...st.projects.get("eski")!, archivedAt: T0 });
    });
    await b.read(st => { assert.equal(st.projects.get("eski")!.archivedAt, T0); });
  } finally { b.close(); }
  const check = new DatabaseSync(path.join(dir, "state.db"));
  assert.equal((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  check.close();
});

it("a version 9 database is upgraded in place: memory records are kept, rules can get a target and replace another", async dir => {
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "fresh");
  const file = path.join(dir, "state.db");
  const columns = (d: DatabaseSync) => d.prepare("SELECT name, type, \"notnull\" FROM pragma_table_info('memories')").all();
  const db = new DatabaseSync(file);
  const fresh = columns(db);
  db.exec("ALTER TABLE memories DROP COLUMN target; ALTER TABLE memories DROP COLUMN overrides; PRAGMA user_version = 9;");
  db.exec(`INSERT INTO memories (project, kind, text, origin, sources, pinned, status, created_at, updated_at) VALUES (NULL, 'preference', 'Kısa rapor', 'user', '[{"type":"message","id":1}]', 1, 'active', '${T0}', '${T0}');`);
  db.close();
  assert.equal(await migrateIfNeeded(dir, "dashboard"), "ready");
  const b = openSql(dir);
  try {
    const kept = { id: 1, project: null, kind: "preference" as const, text: "Kısa rapor", origin: "user" as const, sources: [{ type: "message" as const, id: 1 }], pinned: true, status: "active" as const, createdAt: T0, updatedAt: T0 };
    await b.read(st => { assert.deepEqual(st.memories.list(), [kept]); });
    await b.write("t", undefined, st => { st.memories.insert({ ...kept, project: "abc", kind: "constraint", target: { role: "worker", levels: [5] }, overrides: 1 }); });
    await b.read(st => { assert.deepEqual([st.memories.get(2)!.target, st.memories.get(2)!.overrides], [{ role: "worker", levels: [5] }, 1]); });
  } finally { b.close(); }
  const check = new DatabaseSync(file);
  assert.deepEqual(columns(check), fresh, "an upgraded database has the same columns as a new one");
  assert.equal((check.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  check.close();
});

it("newer user_version is refused", async dir => {
  const db = new DatabaseSync(path.join(dir, "state.db"));
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  db.close();
  await assert.rejects(migrateIfNeeded(dir, "dashboard"), /daha yeni/);
});

it("export then parseLegacy equals snapshot, including writes after the move", async dir => {
  writeFileSync(path.join(dir, "state.json"), JSON.stringify(legacySource()));
  await migrateIfNeeded(dir, "dashboard");
  const b = openSql(dir);
  await b.write("you", "human", st => {
    st.tasks.insert({ title: "after", description: "", status: "todo", assignee: null, createdBy: "you", createdAt: T0, updatedAt: T0, log: [] });
    st.messages.insert({ from: "you", to: "all", text: "sonra", at: T0 });
  });
  b.close();
  const out = path.join(dir, "export.json");
  await exportState(dir, out);
  assert.deepEqual(parseLegacy(readFileSync(out, "utf8")), await snapshotOf(dir));
});

/** Runs every migration case on its own temp folder. Returns the number of failed cases. */
export async function migrateTests(): Promise<number> {
  let failed = 0;
  for (const [title, fn] of cases) {
    const dir = mkdtempSync(path.join(os.tmpdir(), "db-migrate-"));
    try { await fn(dir); console.log(`  ok   migrate: ${title}`); }
    catch (e) { failed++; console.error(`  FAIL migrate: ${title}\n       ${(e as Error).message.split("\n").join("\n       ")}`); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return failed;
}
