/**
 * Process-wide guard against nested state transactions (see src/db/api.ts).
 * True only while a backend is synchronously executing a read/write callback.
 */
let inTx = false;

/** True when a read/write callback is currently running on the call stack. */
export function inTransaction(): boolean { return inTx; }

/** Runs `fn` synchronously with the nesting guard active; always clears it on return or throw. */
export function runInTransaction<T>(fn: () => T): T {
  if (inTx) throw new Error("nested state transaction");
  inTx = true;
  try { return fn(); } finally { inTx = false; }
}
