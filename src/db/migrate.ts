/**
 * One-way migration from legacy `<dir>/state.json` to `<dir>/state.db` (design section 7)
 * and rollback export from `<dir>/state.db` back to legacy JSON format.
 */
import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { State } from "../store.js";
import { parseLegacy, retryFs, withLegacyLock } from "./legacy.js";
import { readStateFile, writeStateFile } from "./sql/import.js";
import { openDatabase } from "./sql/open.js";
import { openSql } from "./sql/store.js";
import { t } from "../i18n/index.js";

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

async function fileExists(file: string): Promise<boolean> {
  try {
    await retryFs(() => fs.stat(file));
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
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

/**
 * Renames leftover `state.db-wal` / `state.db-shm` sidecars when `state.db` is absent,
 * so opening or creating a fresh/migrated database cannot pick up garbage WAL frames.
 */
async function moveStaleWalFiles(dir: string): Promise<void> {
  const dbFile = path.join(dir, "state.db");
  const baseMs = Date.now();
  for (const name of ["state.db-wal", "state.db-shm"]) {
    const src = path.join(dir, name);
    if (!(await fileExists(src))) continue;
    if (await fileExists(dbFile)) return;
    let dest = "";
    for (let offsetSec = 0; offsetSec < 86_400; offsetSec++) {
      const candidate = path.join(dir, `${name}.stale-${formatLocalTimestamp(new Date(baseMs + offsetSec * 1000))}`);
      if (!(await fileExists(candidate))) {
        dest = candidate;
        break;
      }
    }
    if (!dest) throw new Error(`Could not allocate a stale backup filename for ${name}`);
    try {
      await retryFs(() => fs.rename(src, dest));
      console.error(`[migrate] Moved stale ${name} (state.db is missing) to ${path.basename(dest)}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw e;
    }
  }
}

async function assertSourceUnchanged(jsonFile: string, sourceSha256: string, stage: string): Promise<void> {
  const current = await readFileIfExists(jsonFile);
  if (!current || sha256(current) !== sourceSha256) {
    throw new Error(`Migration aborted: state.json changed ${stage}`);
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
 * an existing backup or exposing a half-written file: writes to a temp file, verifies its SHA-256, links to the
 * final name (reusing an identical existing backup or advancing one second on conflict), and removes the temp file.
 */
async function backupLegacyFile(dir: string, sourceBytes: Buffer, sourceSha: string): Promise<string> {
  const tmp = path.join(dir, `state.backup.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    await retryFs(() => fs.writeFile(tmp, sourceBytes, { flag: "wx" }));
    const written = await retryFs(() => fs.readFile(tmp));
    if (sha256(written) !== sourceSha) {
      throw new Error("Backup verification failed: SHA-256 mismatch for temporary backup file");
    }

    const startMs = Date.now();
    for (let offsetSec = 0; offsetSec < 86_400; offsetSec++) {
      const name = `state.backup-${formatLocalTimestamp(new Date(startMs + offsetSec * 1000))}-pre-sqlite.json`;
      const target = path.join(dir, name);
      try {
        await retryFs(() => fs.link(tmp, target));
        return name;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") {
          const existing = await retryFs(() => fs.readFile(target));
          if (existing.equals(sourceBytes)) return name;
          continue;
        }
        throw e;
      }
    }
    throw new Error("Could not allocate a unique backup filename for state.json");
  } finally {
    await retryFs(() => fs.rm(tmp, { force: true })).catch(() => undefined);
  }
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

  if (await fileExists(dbFile)) {
    const db = openDatabase(dbFile);
    try { db.close(); } catch { /* ignore */ }
    if (who === "dashboard" && (await fileExists(jsonFile))) {
      const probe = await readFileIfExists(jsonFile);
      if (probe && isValidJsonObject(probe.toString("utf8"))) {
        return withLegacyLock(dir, () => resumeLeftoverJson(dir, jsonFile));
      }
    }
    return "ready";
  }

  if (!(await fileExists(jsonFile))) {
    await fs.mkdir(dir, { recursive: true });
    await moveStaleWalFiles(dir);
    const db = openDatabase(dbFile);
    try { db.close(); } catch { /* ignore */ }
    return "fresh";
  }

  const probe = await readFileIfExists(jsonFile);
  if (!probe) {
    if (await fileExists(dbFile)) {
      const db = openDatabase(dbFile);
      try { db.close(); } catch { /* ignore */ }
      return "ready";
    }
    await fs.mkdir(dir, { recursive: true });
    await moveStaleWalFiles(dir);
    const db = openDatabase(dbFile);
    try { db.close(); } catch { /* ignore */ }
    return "fresh";
  }

  const probeText = probe.toString("utf8");
  if (!isValidJsonObject(probeText)) {
    if (await fileExists(dbFile)) {
      const db = openDatabase(dbFile);
      try { db.close(); } catch { /* ignore */ }
      return "ready";
    }
    throw missingDbError(probeText);
  }

  if (who === "mcp") {
    throw new Error(t("db.openPanelOnce"));
  }

  return withLegacyLock(dir, async () => {
    if (await fileExists(dbFile)) {
      const db = openDatabase(dbFile);
      try { db.close(); } catch { /* ignore */ }
      return resumeLeftoverJson(dir, jsonFile);
    }

    const raw = await readFileIfExists(jsonFile);
    if (!raw) {
      if (await fileExists(dbFile)) {
        const db = openDatabase(dbFile);
        try { db.close(); } catch { /* ignore */ }
        return "ready";
      }
      await moveStaleWalFiles(dir);
      const db = openDatabase(dbFile);
      try { db.close(); } catch { /* ignore */ }
      return "fresh";
    }

    const text = raw.toString("utf8");
    if (!isValidJsonObject(text)) {
      if (await fileExists(dbFile)) {
        const db = openDatabase(dbFile);
        try { db.close(); } catch { /* ignore */ }
        return "ready";
      }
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
      await assertSourceUnchanged(jsonFile, sourceSha256, "during migration");
      if (await fileExists(dbFile)) {
        throw new Error("Migration aborted: state.db already exists");
      }
      await moveStaleWalFiles(dir);
      if (await fileExists(dbFile)) {
        throw new Error("Migration aborted: state.db already exists");
      }
      await retryFs(() => fs.rename(tmpFile, dbFile));
      await assertSourceUnchanged(jsonFile, sourceSha256, "before writing migration note");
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
  if (!(await fileExists(dbFile))) throw new Error(`state.db not found: ${dbFile}`);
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
