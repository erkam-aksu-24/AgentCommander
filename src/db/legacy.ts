/**
 * Legacy JSON state file I/O, Windows transient-error retries, cross-process folder lock,
 * and historical state.json migrations.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { defaultSettings, emptyState, type Settings, type State } from "../store.js";

export const MAX_MESSAGES_KEPT = 1000;
export const MAX_RUNS_KEPT = 200;

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const TRANSIENT = new Set(["EEXIST", "EPERM", "EACCES", "EBUSY"]);

/** Retries a file operation that Windows rejects while another process (reader, antivirus, indexer) briefly holds the file. */
export async function retryFs<T>(fn: () => Promise<T>, tries = 14): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (i >= tries || !["EPERM", "EACCES", "EBUSY"].includes(code)) throw e;
      await sleep(15 + i * 15 + Math.random() * 20);
    }
  }
}

async function acquireLock(lockDir: string): Promise<void> {
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      await fs.mkdir(lockDir);
      return;
    } catch (e) {
      if (!TRANSIENT.has((e as NodeJS.ErrnoException).code ?? "")) throw e; // Windows reports EPERM/EACCES/EBUSY while another process is deleting or holding the lock dir
      try { // break a stale lock left by a crashed process
        const st = await fs.stat(lockDir);
        if (Date.now() - st.mtimeMs > 10_000) await fs.rmdir(lockDir);
      } catch { /* raced with the owner; retry */ }
      if (Date.now() > deadline) throw new Error("Could not lock the shared workspace (busy for 8s). Try again.");
      await sleep(20 + Math.random() * 30);
    }
  }
}

/** Runs `fn` while holding `<dir>/state.lock`, creating `dir` first if needed. */
export async function withLegacyLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const lockDir = path.join(dir, "state.lock");
  await fs.mkdir(dir, { recursive: true });
  await acquireLock(lockDir);
  try {
    return await fn();
  } finally {
    await fs.rmdir(lockDir).catch(() => undefined);
  }
}

/** Parses legacy state.json text and applies historical schema migrations. */
export function parseLegacy(text: string): State {
  try {
    const parsed = JSON.parse(text) as Partial<State>;
    const s: State = { ...emptyState(), ...parsed };
    const d = defaultSettings();
    const old = (parsed.settings ?? {}) as Partial<Settings> & { routing?: Record<string, string> };
    s.settings = { ...d, ...old, team: { ...d.team, ...(old.team ?? {}) }, manager: { ...d.manager, ...(old.manager ?? {}) } };
    if (old.routing && !old.team) { // migrate the 4-tier routing table to levels 1–6
      const r = old.routing, pick = (...k: string[]) => k.map(x => r[x]).find(Boolean);
      const set = (lv: string, id: string | undefined) => { if (id) s.settings.team[lv] = { engine: "agy", model: id }; };
      set("1", pick("simple")); set("2", pick("simple")); set("3", pick("medium")); set("4", pick("medium")); set("5", pick("hard")); set("6", pick("orchestrate"));
    }
    delete (s.settings as { routing?: unknown }).routing;
    if ((old as { skipPermissions?: boolean }).skipPermissions === true && !old.permission) s.settings.permission = "full"; // migrate the old boolean
    delete (s.settings as { skipPermissions?: unknown }).skipPermissions;
    for (const t of s.tasks) { // migrate difficulty words to levels
      const dw = (t as { difficulty?: string }).difficulty;
      if (dw) { t.level = t.level ?? ({ simple: 1, medium: 3, hard: 5, orchestrate: 6 } as Record<string, number>)[dw]; delete (t as { difficulty?: string }).difficulty; }
    }
    for (const [name, p] of Object.entries(s.profiles)) if ((p.mode as string) !== "manual") delete s.profiles[name]; // automatic workers are team-table driven now
    return s;
  } catch (e) {
    throw new Error(`state.json is unreadable: ${(e as Error).message}`);
  }
}

/** Reads `<dir>/state.json` (ENOENT → emptyState). */
export async function readLegacy(dir: string): Promise<State> {
  let text: string;
  try {
    text = await retryFs(() => fs.readFile(path.join(dir, "state.json"), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw new Error(`state.json is unreadable: ${(e as Error).message}`);
  }
  return parseLegacy(text);
}

/** Applies history caps and atomically saves `s` to `<dir>/state.json` (tmp + rename). */
export async function saveLegacy(dir: string, s: State): Promise<void> {
  if (s.messages.length > MAX_MESSAGES_KEPT) s.messages = s.messages.slice(-MAX_MESSAGES_KEPT);
  if (s.runs.length > MAX_RUNS_KEPT) s.runs = s.runs.slice(-MAX_RUNS_KEPT);
  const file = path.join(dir, "state.json");
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(s, null, 2));
  await retryFs(() => fs.rename(tmp, file));
}
