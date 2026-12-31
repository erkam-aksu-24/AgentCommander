/**
 * SQLite schema for state.db (version 10; MIGRATIONS upgrades older files in place).
 * Scalar fields map 1:1 to columns; short lists and nested documents use JSON TEXT; booleans use INTEGER 0/1.
 * Dictionary tables have `rowid INTEGER PRIMARY KEY` plus a UNIQUE key so `ORDER BY rowid` preserves insertion order.
 */

export const SCHEMA_VERSION = 10;

/**
 * Memory records and their search index: one row per record with the same rowid, holding folded text (textsearch.ts).
 * This is the table as version 8 created it. Later columns go into their own ALTER statements, which run after it in a fresh database
 * too: a column added here would already exist when an upgrade from version 7 reaches the step that adds it.
 */
const MEMORY_SQL = `
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project TEXT,
  kind TEXT NOT NULL,
  topic TEXT,
  text TEXT NOT NULL,
  origin TEXT NOT NULL,
  sources TEXT NOT NULL,
  pinned INTEGER,
  edited INTEGER,
  status TEXT NOT NULL,
  merged_into INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memories_project ON memories (project, status);
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(text);
`;

/** Whom a rule is for (JSON), and the general rule a project's rule takes the place of. */
const MEMORY_RULES_SQL = "ALTER TABLE memories ADD COLUMN target TEXT; ALTER TABLE memories ADD COLUMN overrides INTEGER;";

/** SQL that upgrades a database from version N to N + 1 (keyed by N). Fresh databases get SCHEMA_SQL directly. */
export const MIGRATIONS: Record<number, string> = {
  1: "ALTER TABLE messages ADD COLUMN card TEXT;",
  2: "ALTER TABLE tasks ADD COLUMN needs_approval INTEGER;",
  3: "ALTER TABLE projects ADD COLUMN gate TEXT; ALTER TABLE runs ADD COLUMN gate TEXT;",
  4: "ALTER TABLE tasks ADD COLUMN rework TEXT; ALTER TABLE tasks ADD COLUMN opinion TEXT; ALTER TABLE projects ADD COLUMN final_approval INTEGER;",
  5: "ALTER TABLE runs ADD COLUMN usage TEXT; ALTER TABLE projects ADD COLUMN budget TEXT;",
  6: "ALTER TABLE teams ADD COLUMN profile TEXT;",
  7: "ALTER TABLE projects ADD COLUMN id TEXT;" + MEMORY_SQL,
  8: "ALTER TABLE projects ADD COLUMN archived_at TEXT;",
  9: MEMORY_RULES_SQL
};

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  project TEXT,
  priority TEXT,
  level INTEGER,
  model TEXT,
  depends_on TEXT,
  skills TEXT,
  team TEXT,
  attempts_since INTEGER,
  triages INTEGER,
  triaged_log INTEGER,
  assignee TEXT,
  needs_approval INTEGER,
  rework TEXT,
  opinion TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_log (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  "by" TEXT NOT NULL,
  at TEXT NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY (task_id, seq)
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL,
  agent TEXT NOT NULL,
  model TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  status TEXT NOT NULL,
  workdir TEXT NOT NULL,
  branch TEXT,
  output TEXT NOT NULL,
  pid INTEGER,
  kind TEXT,
  engine TEXT,
  project TEXT,
  stopped INTEGER,
  base_commit TEXT,
  gate TEXT,
  usage TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
CREATE INDEX IF NOT EXISTS idx_runs_task_id ON runs(task_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  "from" TEXT NOT NULL,
  "to" TEXT NOT NULL,
  text TEXT NOT NULL,
  at TEXT NOT NULL,
  project TEXT,
  kind TEXT,
  card TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project);

CREATE TABLE IF NOT EXISTS projects (
  rowid INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  path TEXT NOT NULL,
  git INTEGER NOT NULL,
  brief TEXT,
  conventions TEXT,
  plan_status TEXT,
  planned_at TEXT,
  plan_note TEXT,
  chat_from INTEGER,
  interview TEXT,
  gate TEXT,
  final_approval INTEGER,
  budget TEXT,
  id TEXT,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS teams (
  rowid INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  project TEXT,
  skills TEXT NOT NULL,
  instructions TEXT,
  start_after TEXT NOT NULL,
  talks_to TEXT NOT NULL,
  owns_api INTEGER,
  created_at TEXT NOT NULL,
  profile TEXT
);

CREATE TABLE IF NOT EXISTS skills (
  rowid INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  source TEXT,
  size INTEGER,
  content TEXT,
  updated_at TEXT NOT NULL,
  global INTEGER NOT NULL,
  manager INTEGER,
  levels TEXT
);

CREATE TABLE IF NOT EXISTS profiles (
  rowid INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL,
  mode TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  skills TEXT NOT NULL,
  project TEXT,
  use_worktree INTEGER NOT NULL,
  extra_instructions TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_error TEXT,
  paused_until INTEGER
);

CREATE TABLE IF NOT EXISTS notes (
  rowid INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locks (
  rowid INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL,
  reason TEXT NOT NULL,
  acquired_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  rowid INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  last_seen TEXT NOT NULL,
  role TEXT
);

CREATE TABLE IF NOT EXISTS cursors (
  rowid INTEGER PRIMARY KEY,
  agent TEXT NOT NULL UNIQUE,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL
);
${MEMORY_SQL}${MEMORY_RULES_SQL}`;
