/**
 * Process-wide entry point for state transactions.
 * Code outside src/db/ accesses state only through `read` / `write` (and `queueAppend`).
 */
import { COLLAB_DIR } from "../store.js";
import type { Backend, Store } from "./api.js";
import { queueAppend } from "./appendQueue.js";
import { openJson } from "./json/store.js";

export { queueAppend };

let backend: Backend | null = null;

/** Returns the active backend for COLLAB_DIR, opening it on first use. */
export function activeBackend(): Backend {
  if (!backend) backend = openJson(COLLAB_DIR);
  return backend;
}

/** Runs `fn` in a read-only transaction (no presence update, expired locks hidden). */
export function read<T>(fn: (st: Store) => T): Promise<T> {
  return activeBackend().read(fn);
}

/** Runs `fn` in a write transaction under lock; cleans expired locks, marks `actor` seen, persists, and flushes queued appends. */
export function write<T>(actor: string, role: string | undefined, fn: (st: Store) => T): Promise<T> {
  return activeBackend().write(actor, role, fn);
}
