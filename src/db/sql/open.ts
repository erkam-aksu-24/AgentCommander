/**
 * Opens or initializes a SQLite state database with required PRAGMAs and schema version checks.
 */
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema.js";

function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  return Number(row?.user_version ?? 0);
}

/**
 * Opens or creates `file`, configures WAL/synchronous/busy_timeout/foreign_keys,
 * initializes the v1 schema when `user_version === 0`, and rejects newer schema versions.
 */
export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    // Allow concurrent startup processes to finish WAL/schema init without spurious SQLITE_BUSY,
    // then restore the short runtime busy_timeout before returning.
    db.exec("PRAGMA busy_timeout = 2500;");

    const version = readUserVersion(db);
    if (version > SCHEMA_VERSION) {
      throw new Error(`Bu veritabanı daha yeni bir sürümle oluşturulmuş: ${file}`);
    }

    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
    db.exec("PRAGMA foreign_keys = ON;");

    if (version === 0) {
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
        if (db.isTransaction) try { db.exec("ROLLBACK"); } catch { /* ignore */ }
        throw e;
      }
    }

    db.exec("PRAGMA busy_timeout = 250;");
    return db;
  } catch (e) {
    try { db.close(); } catch { /* ignore */ }
    throw e;
  }
}
