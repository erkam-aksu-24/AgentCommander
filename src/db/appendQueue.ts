/**
 * Post-commit file append queue (used by project chat JSONL archives).
 * Lines queued during a write transaction are flushed to disk only after state commits.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { retryFs } from "./legacy.js";

export interface AppendItem { file: string; line: string }

let currentQueue: AppendItem[] | null = null;

/** Queues a line to be appended to a file right after the current write successfully commits. */
export function queueAppend(file: string, line: string): void {
  currentQueue?.push({ file, line });
}

/** Runs `fn` with a fresh append queue, restoring the previous queue afterwards (also when `fn` throws). */
export function collectAppends<T>(fn: () => T): { result: T; items: AppendItem[] } {
  const items: AppendItem[] = [];
  const prev = currentQueue;
  currentQueue = items;
  try {
    return { result: fn(), items };
  } finally {
    currentQueue = prev;
  }
}

/** Appends each queued line to its file with retry; logs and continues on error. */
export async function flushAppends(items: AppendItem[]): Promise<void> {
  for (const { file, line } of items) {
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await retryFs(() => fs.appendFile(file, line, "utf8"));
    } catch (e) {
      console.error(`append failed (${file}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
