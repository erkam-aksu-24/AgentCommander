import os from "node:os";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withState } from "../store.js";
import type { Store } from "../db/api.js";
import { write } from "../db/tx.js";
import { autoSyncClaudeSkills } from "../skillsync.js";

export const PORT = Number(process.env.PORT ?? 4777);
export const PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? PORT + 1);
export const HUMAN = (process.env.HUMAN_NAME ?? "you").trim();
export const DISPLAY_NAME = (process.env.DISPLAY_NAME ?? os.userInfo().username).trim() || HUMAN;
export const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
export const INDEX_JS = fileURLToPath(new URL("../index.js", import.meta.url)).replace(/\\/g, "/");
export const RESERVED = new Set([HUMAN.toLowerCase(), "claude-code", "manager", "all", "dispatcher"]);
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,30}$/;
export const PROJECT_RE = /^[\w. -]{1,60}$/;
export const FILE_RE = /^[\w. ()-]{1,120}\.(md|markdown|txt|pdf|json|ya?ml|csv)$/i;
export const MODEL_LABEL_RE = /^[A-Za-z0-9._:/ ()+-]{1,80}$/; // manual (IDE) profiles: a free label like "Orchestrator (Argon)"
export const MAX_UPLOAD = 25 * 1024 * 1024;
export const PRIORITIES = ["low", "medium", "high", "critical"] as const;
export const VERSION = (() => {
  try {
    const v = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "1.0.0";
    return v.split(".").slice(0, 2).join(".");
  } catch { return "1.0"; }
})();

/** Identifies this build (mtime of dist/dashboard.js) so the launcher can tell a stale server from a current one. */
export const BUILD_ID = (() => {
  try { return Math.floor(statSync(fileURLToPath(new URL("../dashboard.js", import.meta.url))).mtimeMs); } catch { return 0; }
})();

export const act = <T>(fn: Parameters<typeof withState<T>>[2]) => withState(HUMAN, "human", fn);
/** The store-based act: one write transaction as the human user. Replaces `act` once every route has moved (plan task 10). */
export const actStore = <T>(fn: (st: Store) => T) => write(HUMAN, "human", fn);

// Real CPU load (percent), sampled every 2s for the header metric.
let cpu = 0;
let lastCpu = os.cpus();
setInterval(() => {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const p = lastCpu[i];
    if (!p) return;
    total += Object.values(c.times).reduce((a, b) => a + b, 0) - Object.values(p.times).reduce((a, b) => a + b, 0);
    idle += c.times.idle - p.times.idle;
  });
  cpu = total > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - idle / total)))) : 0;
  lastCpu = now;
}, 2000).unref();

export function cpuPct(): number {
  return cpu;
}

const VIEWER_STALE_MS = 120_000; // no poll for 2 min = window is gone (covers minimized windows that are throttled)
let viewerSeen = false, lastPollAt = 0, goodbyeAt = 0;

export const viewer = {
  polled() {
    // Panel just opened (first poll, or first poll after it was closed): pick up skills added in Claude Code since then, so the "/" list is current.
    const opened = !viewerSeen || goodbyeAt > lastPollAt || Date.now() - lastPollAt > VIEWER_STALE_MS;
    if (opened) void autoSyncClaudeSkills(HUMAN);
    viewerSeen = true;
    lastPollAt = Date.now();
  },
  /** 0 while a panel is open; otherwise the time it was closed. */
  goneAt(): number {
    if (!viewerSeen) return 0;
    if (goodbyeAt > lastPollAt) return goodbyeAt;
    if (Date.now() - lastPollAt > VIEWER_STALE_MS) return lastPollAt;
    return 0;
  },
  bye() {
    goodbyeAt = Date.now();
  }
};

export const preview = { dir: "", src: "", up: false };
