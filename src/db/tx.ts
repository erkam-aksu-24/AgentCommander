/**
 * Process-wide entry point for state transactions.
 * Code outside src/db/ accesses state only through `read` / `write` (and `queueAppend`).
 */
import { COLLAB_DIR } from "../store.js";
import type { Backend, Store } from "./api.js";
import { queueAppend } from "./appendQueue.js";
import { inTransaction } from "./guard.js";
import { migrateIfNeeded } from "./migrate.js";
import { openSql } from "./sql/store.js";

export { queueAppend };

export type StoreRole = "dashboard" | "mcp";
export type StoreStatus = Awaited<ReturnType<typeof migrateIfNeeded>>;

let storeRole: StoreRole = "mcp";
let backendPromise: Promise<Backend> | null = null;
let lastStatus: StoreStatus | undefined;

/** Sets the process role ("dashboard" or "mcp") before the store is first opened. Defaults to "mcp". */
export function setStoreRole(role: StoreRole): void {
  storeRole = role;
}

/** Returns the migrateIfNeeded result from the last successful backend open, if opened yet. */
export function storeStatus(): StoreStatus | undefined {
  return lastStatus;
}

/**
 * Returns the active SQLite backend for COLLAB_DIR, opening it once lazily.
 * Runs `migrateIfNeeded` before `openSql` so nothing opens `state.db` while a migration is in progress.
 * If opening fails, the shared promise is cleared so the next call retries.
 */
export function activeBackend(): Promise<Backend> {
  if (!backendPromise) {
    backendPromise = (async (): Promise<Backend> => {
      try {
        const status = await migrateIfNeeded(COLLAB_DIR, storeRole);
        const b = openSql(COLLAB_DIR);
        lastStatus = status;
        return b;
      } catch (err) {
        backendPromise = null;
        throw err;
      }
    })();
  }
  return backendPromise;
}

/** Runs `fn` in a read-only transaction (no presence update, expired locks hidden). */
export function read<T>(fn: (st: Store) => T): Promise<T> {
  if (inTransaction()) return Promise.reject(new Error("nested state transaction"));
  return activeBackend().then(b => b.read(fn));
}

/** Runs `fn` in a write transaction under lock; cleans expired locks, marks `actor` seen, persists, and flushes queued appends. */
export function write<T>(actor: string, role: string | undefined, fn: (st: Store) => T): Promise<T> {
  if (inTransaction()) return Promise.reject(new Error("nested state transaction"));
  return activeBackend().then(b => b.write(actor, role, fn));
}
