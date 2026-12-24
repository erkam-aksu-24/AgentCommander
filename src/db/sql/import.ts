/**
 * Writes a full State object into a brand-new SQLite database file (keeping original IDs and key order)
 * and reads a SQLite database file back read-only as a full State snapshot.
 */
import { closeSync, openSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { State } from "../../store.js";
import type { HistoryWindow } from "../api.js";
import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema.js";
import { createSqlStore, messageParams, MSG_COLS, RUN_COLS, runParams, TASK_COLS, taskParams } from "./store.js";

const ALL: HistoryWindow = { messages: Number.MAX_SAFE_INTEGER, runs: Number.MAX_SAFE_INTEGER };

/**
 * Creates a brand-new SQLite database at `file` (failing if it already exists), applies the schema and
 * user_version in DELETE journal mode (leaving no -wal/-shm files), and inserts every record of `s` in
 * one transaction while preserving original IDs and dictionary key order.
 */
export function writeStateFile(
  file: string,
  s: State,
  record: { migratedAt: string; sourceSha256: string }
): void {
  closeSync(openSync(file, "wx"));
  let db: DatabaseSync | undefined;
  let clearStmts: (() => void) | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec("PRAGMA journal_mode = DELETE;");
    db.exec("PRAGMA synchronous = NORMAL;");
    db.exec("PRAGMA foreign_keys = ON;");

    db.exec("BEGIN IMMEDIATE");
    db.exec(SCHEMA_SQL);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);

    const built = createSqlStore(db);
    clearStmts = built.clearStmts;
    const { store, stmt } = built;

    const insMeta = stmt("INSERT INTO meta (key, value) VALUES (?, ?)");
    insMeta.run("nextMessageId", String(s.nextMessageId));
    insMeta.run("nextTaskId", String(s.nextTaskId));
    insMeta.run("nextRunId", String(s.nextRunId));
    insMeta.run("migratedAt", record.migratedAt);
    insMeta.run("sourceSha256", record.sourceSha256);

    const insTask = stmt(`INSERT INTO tasks (${TASK_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insLog = stmt('INSERT INTO task_log (task_id, seq, "by", at, note) VALUES (?, ?, ?, ?, ?)');
    for (const t of s.tasks) {
      insTask.run(...taskParams(t.id, t));
      if (Array.isArray(t.log)) {
        for (let i = 0; i < t.log.length; i++) {
          const e = t.log[i]!;
          insLog.run(t.id, i, e.by, e.at, e.note);
        }
      }
    }

    const insRun = stmt(`INSERT INTO runs (${RUN_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const r of s.runs) insRun.run(...runParams(r.id, r));

    const insMsg = stmt(`INSERT INTO messages (${MSG_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const m of s.messages) insMsg.run(...messageParams(m.id, m));

    for (const [k, v] of Object.entries(s.projects)) store.projects.put(k, v);
    for (const [k, v] of Object.entries(s.teams)) store.teams.put(k, v);
    for (const [k, v] of Object.entries(s.skills)) store.skills.put(k, v);
    for (const [k, v] of Object.entries(s.profiles)) store.profiles.put(k, v);
    for (const [k, v] of Object.entries(s.notes)) store.notes.put(k, v);
    for (const [k, v] of Object.entries(s.locks)) store.locks.put(k, v);
    for (const [k, v] of Object.entries(s.agents)) store.agents.put(k, v);
    for (const [k, v] of Object.entries(s.cursors)) store.cursors.set(k, v);
    store.settings.set(s.settings);

    db.exec("COMMIT");
  } catch (e) {
    if (db) try { db.exec("ROLLBACK"); } catch { /* ignore */ }
    clearStmts?.();
    if (db) {
      try { db.close(); } catch { /* ignore */ }
      db = undefined;
    }
    try { rmSync(file, { force: true }); } catch { /* ignore */ }
    throw e;
  } finally {
    clearStmts?.();
    if (db) {
      try { db.close(); } catch { /* ignore */ }
      db = undefined;
    }
  }
}

/** Opens `file` read-only and returns the full state in the same shape as Store.snapshot({ messages: all, runs: all }). */
export function readStateFile(file: string): State {
  const db = new DatabaseSync(file, { readOnly: true });
  const { store, clearStmts } = createSqlStore(db);
  try {
    db.exec("BEGIN");
    const snap = store.snapshot(ALL);
    db.exec("COMMIT");
    return snap;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* ignore */ }
    throw e;
  } finally {
    clearStmts();
    try { db.close(); } catch { /* ignore */ }
  }
}
