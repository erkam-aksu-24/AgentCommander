/** Constants and small helpers shared by the dispatcher modules (no mutable state here; see state.ts). */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COLLAB_DIR, type Engine, type Run, type Settings } from "../store.js";
import { chatContext } from "../chat.js";
import { memoryText } from "../memory.js";
import { MEMORY_BUDGET } from "../memory-config.js";
import type { Store } from "../db/api.js";
import { write } from "../db/tx.js";
import type { Route } from "../models.js";
import { getEngine, type Spawned } from "../engines/index.js";
import { t } from "../i18n/index.js";

export const MAX_ATTEMPTS = 3;
export const MANAGER_TIMEOUT_S = 1500;
export const INTERVIEW_TIMEOUT_S = 300;
export const INTERVIEW_DRAFT_TIMEOUT_S = 600;
/** A worker that failed because a permission was refused: retrying the same run cannot help. */
export const PERMISSION_RE = /permission denied|EACCES|headless mode cannot prompt for|not allowed by (the )?permission/i;
/** Turkish failure note of a run killed by its timeout (distinct from an ordinary non-zero exit). */
export const timeoutText = (seconds: number) => t("dispatch.timeout", { minutes: Math.round(seconds / 60) });
/** The collab MCP server entry point (dist/index.js next to dist/dispatcher.js). */
export const INDEX_JS = fileURLToPath(new URL("../index.js", import.meta.url));
export const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export type ManagerKind = Exclude<NonNullable<Run["kind"]>, "worker">;

export function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile("git", args, { cwd, windowsHide: true }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))));
}

/** Last chat messages the human operator addressed to the manager (or everyone): standing instructions for manager runs. */
export function humanNotes(st: Store, project?: string | null): string[] {
  const humans = new Set(Object.entries(st.agents.all()).filter(([, a]) => a.role === "human").map(([n]) => n));
  const pool = project
    ? [...chatContext(st, null).messages, ...chatContext(st, project).messages].sort((a, b) => a.id - b.id)
    : chatContext(st, null).messages;
  return pool.filter(m => humans.has(m.from) && (m.to === "manager" || m.to === "all")).slice(-8)
    .map(m => `[${m.at.slice(0, 16).replace("T", " ")}] ${m.text.slice(0, 600)}`);
}

/** Memory for a manager run; `seen` is text its prompt carries anyway. */
export const managerMemory = (st: Store, project: string | null | undefined, about: string, seen = "") =>
  memoryText(st, { project, about, seen, budget: MEMORY_BUDGET, reader: { role: "manager" } });

export const workerLabel = (r: Pick<Route, "engine" | "model">) => {
  const s = (r.engine === "agy" ? r.model : `${r.engine}-${r.model}`).replace(/[/~#:]/g, "-");
  return s.length > 48 ? `${s.slice(0, 40)}-${createHash("sha1").update(s).digest("hex").slice(0, 6)}` : s;
};

/** Per-run collab environment variables passed to every engine run and to the collab MCP server config. */
export function collabEnv(o: { role: "worker" | "manager"; agent: string; project?: string; chat?: boolean; run?: string }): Record<string, string> {
  return {
    COLLAB_DIR,
    AGENT_NAME: o.agent,
    ROLE: o.role,
    ...(o.project ? { COLLAB_PROJECT: o.project } : {}),
    ...(o.chat ? { COLLAB_CHAT: "1" } : {}),
    ...(o.run ? { COLLAB_RUN: o.run } : {}) // manager run kind: only plan/chat runs (started by the user) create tasks without approval in full mode
  };
}

/** Returns an actionable Turkish error if `engine` requires global manager MCP setup and it is not ready; null otherwise. */
export async function managerSetupError(engine: string): Promise<string | null> {
  const adapter = getEngine(engine);
  if (!adapter?.managerSetup) return null;
  const st = await adapter.managerSetup.status(INDEX_JS);
  return st.state === "ok" ? null : t("dispatch.managerNotConnected", { engine: adapter.label });
}

/** Terminal note appended to sandboxed agy manager prompts, listing writable absolute paths. */
export function managerSandboxNote(dirs: string[]): string {
  const abs = [...new Set(dirs.filter(Boolean).map(d => path.resolve(d)))];
  const list = abs.length ? ` Writable directories: ${abs.join(", ")}.` : "";
  return `Terminal note: your terminal starts in a neutral read-only folder (not the project folder) and every command starts fresh (cd does not persist). Always use absolute paths inside the writable directories (including for file writes such as ROADMAP.md or REPORT.md): for example git -C <dir> status, git -C <dir> merge --no-ff <branch>, or chain in ONE command: Set-Location <dir>; npm test.${list} Never try to write outside these directories.`;
}

/** The manager's engine and model; throws when that engine is not registered or cannot manage. */
export function managerRoute(settings: Pick<Settings, "manager">): { engine: Engine; model: string } {
  const { engine, model } = settings.manager;
  if (!getEngine(engine)?.canManage) throw new Error(t("dispatch.managerEngineUnavailable", { engine }));
  return { engine, model };
}

/** Run record fields of a manager run: model "<engine>:<model>" and the engine. */
export const managerRunTag = (manager: Settings["manager"]) => ({ model: `${manager.engine}:${manager.model}`, engine: manager.engine });

/**
 * Inserts the "running" record of a manager run (inside a write transaction). `manager` defaults to the current settings' manager.
 * Returns the run id and the manager the run was tagged with.
 */
export function insertManagerRun(
  st: Store,
  o: { kind: ManagerKind; workdir: string; project?: string | null; taskId?: number; manager?: Settings["manager"]; startedAt?: string }
): { id: number; manager: Settings["manager"] } {
  const manager = o.manager ?? st.settings.get().manager;
  const r = st.runs.insert({
    taskId: o.taskId ?? 0, agent: "manager", ...managerRunTag(manager), kind: o.kind,
    ...(o.project ? { project: o.project } : {}), startedAt: o.startedAt ?? new Date().toISOString(), status: "running", workdir: o.workdir, output: ""
  });
  return { id: r.id, manager };
}

export const prepErrorText = (e: unknown) => t("dispatch.prepError", { error: e instanceof Error ? e.message : String(e) });

/**
 * Marks a manager run record that never got a process (building its prompt threw after the record was inserted) as failed, so it
 * does not stay "running" until the next restart. `extra` updates related state in the same transaction.
 */
export function failUnstartedRun(runId: number, e: unknown, extra?: (st: Store, msg: string) => void): Promise<void> {
  const msg = prepErrorText(e);
  return write("manager", "manager", st => {
    st.runs.update(runId, { status: "error", endedAt: new Date().toISOString(), output: msg });
    extra?.(st, msg);
  }).catch(() => undefined);
}

/** Periodically copies the process output into the run record so the dashboard can show it live. */
export function liveFlush(actor: string, runId: number, sp: Pick<Spawned, "child" | "read">): NodeJS.Timeout {
  let last = "";
  // the pid at once (not only when output arrives): startup recovery uses it to end an engine a crashed panel left behind
  if (sp.child.pid) void write(actor, "worker", st => { st.runs.update(runId, { pid: sp.child.pid }); }).catch(() => undefined);
  return setInterval(() => {
    const out = sp.read();
    if (out === last) return;
    last = out;
    void write(actor, "worker", st => { st.runs.update(runId, { output: out, pid: sp.child.pid }); }).catch(() => undefined);
  }, 4000);
}
