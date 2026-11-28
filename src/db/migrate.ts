/**
 * One-way migration from legacy `<dir>/state.json` to `<dir>/state.db` (design section 7)
 * and rollback export from `<dir>/state.db` back to legacy JSON format.
 */
import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { State } from "../store.js";
import { parseLegacy, retryFs, withLegacyLock } from "./legacy.js";
import { readStateFile, writeStateFile } from "./sql/import.js";
import { openDatabase } from "./sql/open.js";
import { openSql } from "./sql/store.js";

const ALL = { messages: Number.MAX_SAFE_INTEGER, runs: Number.MAX_SAFE_INTEGER };

const sha256 = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");

/** Formats a Date as local `YYYYMMDD-HHMMSS`. */
export function formatLocalTimestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function isValidJsonObject(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

async function readFileIfExists(file: string): Promise<Buffer | null> {
  try {
    return await retryFs(() => fs.readFile(file));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

function missingDbError(text: string): Error {
  return new Error(`state.db is missing and state.json is not valid JSON. First 300 characters of state.json: ${text.slice(0, 300)}`);
}

async function removeTempDbFiles(tmpFile: string): Promise<void> {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    await retryFs(() => fs.rm(`${tmpFile}${suffix}`, { force: true }));
  }
}

function joinPath(base: string, key: string): string {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return base ? `${base}.${key}` : key;
  return `${base}[${JSON.stringify(key)}]`;
}

/** Finds the first differing property/index path between two values for diagnostic reporting. */
function firstDiffPath(a: unknown, b: unknown, pathSoFar = ""): string | null {
  if (Object.is(a, b)) return null;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return pathSoFar || "<root>";
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return pathSoFar || "<root>";
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      const p = `${pathSoFar}[${i}]`;
      if (i >= a.length || i >= b.length) return p;
      const diff = firstDiffPath(a[i], b[i], p);
      if (diff !== null) return diff;
    }
    return null;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(bo), ...Object.keys(ao)])) {
    const p = joinPath(pathSoFar, k);
    if (!Object.hasOwn(ao, k) || !Object.hasOwn(bo, k)) return p;
    const diff = firstDiffPath(ao[k], bo[k], p);
    if (diff !== null) return diff;
  }
  return null;
}

/**
 * Copies `sourceBytes` to `state.backup-<YYYYMMDD-HHMMSS>-pre-sqlite.json` (local time) without ever overwriting
 * an existing backup. Reuses an existing file if its bytes are identical; otherwise advances one second at a time.
 * Verifies the written backup's SHA-256 against `sourceSha`.
 */
async function backupLegacyFile(dir: string, sourceBytes: Buffer, sourceSha: string): Promise<string> {
  const startMs = Date.now();
  for (let offsetSec = 0; offsetSec < 86_400; offsetSec++) {
    const name = `state.backup-${formatLocalTimestamp(new Date(startMs + offsetSec * 1000))}-pre-sqlite.json`;
    const target = path.join(dir, name);
    try {
      await retryFs(() => fs.writeFile(target, sourceBytes, { flag: "wx" }));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") {
        const existing = await retryFs(() => fs.readFile(target));
        if (existing.equals(sourceBytes)) return name;
        continue;
      }
      throw e;
    }
    const written = await retryFs(() => fs.readFile(target));
    if (sha256(written) !== sourceSha) {
      throw new Error(`Backup verification failed: SHA-256 mismatch for ${name}`);
    }
    return name;
  }
  throw new Error("Could not allocate a unique backup filename for state.json");
}

/** Atomically replaces `<dir>/state.json` with the intentionally non-JSON migration note. */
async function writeMigrationNote(dir: string, backupName: string): Promise<void> {
  const note = `Durum SQLite'a tasindi (state.db). Yedek: ${backupName}. Bu dosya bilerek JSON degildir.\n`;
  const jsonFile = path.join(dir, "state.json");
  const noteTmp = `${jsonFile}.${process.pid}.tmp`;
  try {
    await retryFs(() => fs.writeFile(noteTmp, note, "utf8"));
    await retryFs(() => fs.rename(noteTmp, jsonFile));
  } catch (e) {
    await fs.rm(noteTmp, { force: true }).catch(() => undefined);
    throw e;
  }
}

async function resumeLeftoverJson(dir: string, jsonFile: string): Promise<"resumed" | "ready"> {
  const raw = await readFileIfExists(jsonFile);
  if (!raw || !isValidJsonObject(raw.toString("utf8"))) return "ready";
  const backupName = await backupLegacyFile(dir, raw, sha256(raw));
  await writeMigrationNote(dir, backupName);
  console.error(`[migrate] Resumed interrupted migration: backed up leftover state.json to ${backupName} and wrote migration note.`);
  return "resumed";
}

/**
 * Ensures `<dir>/state.db` is ready to use, migrating legacy `<dir>/state.json` when called by the dashboard.
 * Follows the exact rules of design section 7: MCP never migrates or touches `state.json`; unknown fields or
 * hash mismatches abort before touching `state.json`; an existing `state.db` always wins.
 */
export async function migrateIfNeeded(dir: string, who: "dashboard" | "mcp"): Promise<"fresh" | "migrated" | "resumed" | "ready"> {
  const dbFile = path.join(dir, "state.db");
  const jsonFile = path.join(dir, "state.json");

  if (existsSync(dbFile)) {
    const db = openDatabase(dbFile);
    db.close();
    if (who === "dashboard" && existsSync(jsonFile)) {
      const probe = await readFileIfExists(jsonFile);
      if (probe && isValidJsonObject(probe.toString("utf8"))) {
        return withLegacyLock(dir, () => resumeLeftoverJson(dir, jsonFile));
      }
    }
    return "ready";
  }

  if (!existsSync(jsonFile)) {
    await fs.mkdir(dir, { recursive: true });
    const db = openDatabase(dbFile);
    db.close();
    return "fresh";
  }

  const probe = await readFileIfExists(jsonFile);
  if (!probe) {
    if (existsSync(dbFile)) {
      const db = openDatabase(dbFile);
      db.close();
      return "ready";
    }
    await fs.mkdir(dir, { recursive: true });
    const db = openDatabase(dbFile);
    db.close();
    return "fresh";
  }

  const probeText = probe.toString("utf8");
  if (!isValidJsonObject(probeText)) {
    throw missingDbError(probeText);
  }

  if (who === "mcp") {
    throw new Error("Paneli bir kez açın; durum yeni biçime taşınacak.");
  }

  return withLegacyLock(dir, async () => {
    if (existsSync(dbFile)) {
      const db = openDatabase(dbFile);
      db.close();
      return resumeLeftoverJson(dir, jsonFile);
    }

    const raw = await readFileIfExists(jsonFile);
    if (!raw) {
      const db = openDatabase(dbFile);
      db.close();
      return "fresh";
    }

    const text = raw.toString("utf8");
    if (!isValidJsonObject(text)) {
      throw missingDbError(text);
    }

    const expected = parseLegacy(text);
    const now = Date.now();
    for (const [k, l] of Object.entries(expected.locks)) {
      if (l.expiresAt <= now) delete expected.locks[k];
    }

    const sourceSha256 = sha256(raw);
    const tmpFile = path.join(dir, "state.db.tmp");
    await removeTempDbFiles(tmpFile);

    try {
      writeStateFile(tmpFile, expected, { migratedAt: new Date().toISOString(), sourceSha256 });
      const actual = readStateFile(tmpFile);
      if (!isDeepStrictEqual(actual, expected)) {
        const diff = firstDiffPath(actual, expected) ?? "<root>";
        throw new Error(`Migration verification failed: state.db differs from state.json at ${diff}`);
      }
      const backupName = await backupLegacyFile(dir, raw, sourceSha256);
      await retryFs(() => fs.rename(tmpFile, dbFile));
      await writeMigrationNote(dir, backupName);
      return "migrated";
    } catch (e) {
      await removeTempDbFiles(tmpFile).catch(() => undefined);
      throw e;
    }
  });
}

/** Exports the entire SQLite state in `dir` as legacy-format JSON to `out` in a single read transaction. */
export async function exportState(dir: string, out: string): Promise<void> {
  const dbFile = path.join(dir, "state.db");
  if (!existsSync(dbFile)) throw new Error(`state.db not found: ${dbFile}`);
  const backend = openSql(dir);
  let state: State;
  try {
    state = await backend.read(st => st.snapshot(ALL));
  } finally {
    backend.close();
  }
  await fs.mkdir(path.dirname(path.resolve(out)), { recursive: true });
  await fs.writeFile(out, JSON.stringify(state, null, 2), "utf8");
}
