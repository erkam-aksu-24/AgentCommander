/**
 * Opens or initializes a SQLite state database with required PRAGMAs and schema version checks.
 */
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, SCHEMA_SQL, SCHEMA_VERSION } from "./schema.js";

const WAIT_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms: number): void {
  Atomics.wait(WAIT_BUF, 0, 0, Math.max(1, Math.floor(ms)));
}

/** True when `e` is a SQLite busy/locked error (SQLITE_BUSY = 5, SQLITE_LOCKED = 6, or matching message). */
export function isBusy(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const code = (e as { errcode?: unknown }).errcode;
  if (typeof code === "number" && ((code & 0xff) === 5 || (code & 0xff) === 6)) return true;
  const msg = (e as { message?: unknown }).message;
  return typeof msg === "string" && (msg.includes("database is locked") || msg.includes("database table is locked") || msg.includes("database is busy"));
}

function retryBusy<T>(fn: () => T, deadline: number): T {
  for (;;) {
    try {
      return fn();
    } catch (e) {
      if (!isBusy(e) || Date.now() >= deadline) throw e;
      sleepSync(20 + Math.random() * 30);
    }
  }
}

/** Applies MIGRATIONS step by step inside one write transaction; a concurrent opener that already upgraded makes this a no-op. */
function migrate(db: DatabaseSync, file: string): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    for (let v = readUserVersion(db); v < SCHEMA_VERSION; v++) {
      const sql = MIGRATIONS[v];
      if (!sql) throw new Error(`Veritabanı sürümü ${v} yükseltilemiyor: ${file}`);
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${v + 1};`);
    }
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* ignore */ }
    throw e;
  }
}

function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  return Number(row?.user_version ?? 0);
}

/**
 * Opens or creates `file`, configures WAL/synchronous/busy_timeout/foreign_keys,
 * initializes the schema when `user_version === 0`, upgrades older versions with MIGRATIONS, and rejects newer schema versions.
 */
export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  const deadline = Date.now() + 8000;
  try {
    db.exec("PRAGMA busy_timeout = 250;");

    const version = retryBusy(() => readUserVersion(db), deadline);
    if (version > SCHEMA_VERSION) {
      throw new Error(`Bu veritabanı daha yeni bir sürümle oluşturulmuş: ${file}`);
    }

    // Concurrent first-open processes can get immediate SQLITE_BUSY on WAL/schema setup; retry up to 8s.
    retryBusy(() => db.exec("PRAGMA journal_mode = WAL;"), deadline);
    retryBusy(() => db.exec("PRAGMA synchronous = NORMAL;"), deadline);
    retryBusy(() => db.exec("PRAGMA foreign_keys = ON;"), deadline);

    if (version === 0) {
      retryBusy(() => {
        db.exec("BEGIN IMMEDIATE");
        try {
          const current = readUserVersion(db);
          if (current > SCHEMA_VERSION) {
            throw new Error(`Bu veritabanı daha yeni bir sürümle oluşturulmuş: ${file}`);
          }
          if (current === 0) {
            db.exec(SCHEMA_SQL);
            db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
          }
          db.exec("COMMIT");
        } catch (e) {
          try { db.exec("ROLLBACK"); } catch { /* ignore */ }
          throw e;
        }
      }, deadline);
    }

    if (version > 0 && version < SCHEMA_VERSION) retryBusy(() => migrate(db, file), deadline);

    return db;
  } catch (e) {
    try { db.close(); } catch { /* ignore */ }
    throw e;
  }
}
