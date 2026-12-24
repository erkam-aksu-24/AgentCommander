/** Runs one manager process (plan/review/chat/triage/interview): registers its handle, enforces the timeout, records the result. */
import path from "node:path";
import { COLLAB_DIR, type Engine, type Settings } from "../store.js";
import { read, write } from "../db/tx.js";
import { getEngine, type Spawned } from "../engines/index.js";
import { skillDir } from "../skills.js";
import { prepareAgySettings, neutralCwd } from "../sandbox.js";
import { killTree } from "../proctree.js";
import type { Store } from "../db/api.js";
import { MANAGER_TIMEOUT_S, collabEnv, failUnstartedRun, liveFlush, managerRoute, managerSandboxNote, managerSetupError, timeoutText, type ManagerKind } from "./common.js";
import { writeManagerMcpConfig } from "./mcpconfig.js";
import { spawnEngine } from "./spawn.js";
import { handles, startManagerBackoff, type Handle } from "./state.js";
import { t } from "../i18n/index.js";

export async function runManager(
  kind: ManagerKind,
  runId: number,
  engine: Engine,
  /** The manager slot taken by the caller (takeManagerSlot); released here once the process is registered or the start failed. */
  release: () => void,
  spawnFn: () => Promise<Spawned> | Spawned,
  onDone: (ok: boolean, out: string, stopped: boolean) => Promise<void>,
  backoff = true,
  timeoutS = MANAGER_TIMEOUT_S
) {
  const label = getEngine(engine)?.label ?? engine;
  let finished = false;
  let sp: Spawned | undefined;
  let flush: NodeJS.Timeout | undefined;
  const clearStarting = release;
  const finish = async (ok: boolean, note: string, stopped = false) => {
    if (finished) return;
    finished = true;
    try {
      if (flush) clearInterval(flush);
      const out = sp?.read() ?? "";
      const textOut = out.trim() ? out : note;
      const usage = sp?.usage?.();
      const parsedOut = ok && sp ? (await sp.result().catch(() => null)) ?? out : (!ok && sp?.outcome?.().trim()) || textOut;
      await write("manager", "manager", st => {
        st.runs.update(runId, { status: ok ? "ok" : "error", endedAt: new Date().toISOString(), output: textOut, pid: undefined, ...(usage ? { usage } : {}), ...(stopped ? { stopped: true } : {}) });
      });
      if (!ok && backoff) startManagerBackoff();
      await onDone(ok, parsedOut, stopped).catch(() => undefined);
    } finally {
      clearStarting();
      handles.delete(runId);
    }
  };
  try {
    const res = spawnFn();
    sp = res instanceof Promise ? await res : res;
    const handle: Handle = { child: sp.child, kind, taskId: 0, stopped: false };
    handles.set(runId, handle);
    clearStarting();
    flush = liveFlush("manager", runId, sp);
    const timer = setTimeout(() => { handle.timedOut = true; killTree(sp!.child); }, timeoutS * 1000);
    sp.child.on("error", e => { clearTimeout(timer); void finish(false, t("dispatch.startFailed", { engine: label, error: e.message })); });
    sp.child.on("close", code => {
      clearTimeout(timer);
      if (handle.stopped) return void finish(false, t("dispatch.stoppedByUser"), true);
      if (handle.timedOut) return void finish(false, `${timeoutText(timeoutS)}\n${sp!.read().slice(-800)}`);
      void finish(code === 0, code === 0 ? "" : `${t("dispatch.exitCode", { code: String(code) })}\n${sp!.read().slice(-800)}`);
    });
  } catch (e) {
    await finish(false, t("dispatch.prepError", { error: (e as Error).message }));
  }
}

/** A plan/review/chat/triage run with the collab MCP server (and Context7/Figma when enabled) attached. */
export async function executeManager(
  kind: "plan" | "review" | "chat" | "triage", prompt: string, runId: number, cwd: string, addDirs: string[], manager: Settings["manager"], commands: string[],
  onDone: (ok: boolean, out: string) => Promise<void>, project: string | undefined, release: () => void
) {
  await runManager(kind, runId, manager.engine, release, async () => {
    const route = managerRoute({ manager });
    const setupErr = await managerSetupError(route.engine);
    if (setupErr) throw new Error(setupErr);
    const cfg = await read(st => st.settings.get());
    const useCtx7 = cfg.context7 && getEngine(route.engine)!.mcp, useFigma = cfg.managerFigma === true && getEngine(route.engine)?.figma === true;
    const env = collabEnv({ role: "manager", agent: "manager", project, chat: kind === "chat", run: kind });
    const mcp = await writeManagerMcpConfig(useCtx7, useFigma, project, kind === "chat", kind);
    if (route.engine === "agy") {
      const full = cfg.permission === "full";
      const dirs = full ? [] : [...new Set([cwd, ...addDirs, path.join(COLLAB_DIR, "worktrees"), COLLAB_DIR].filter(Boolean).map(d => path.resolve(d)))];
      const extra = full ? undefined : [...(cfg.sandboxAllow ?? []), ...dirs.map(d => `write_file(${d})`)];
      const agySettings = await prepareAgySettings({ manager: true, sandbox: !full, context7: useCtx7, extra });
      return spawnEngine(route.engine, {
        model: route.model,
        prompt: full ? prompt : `${prompt}\n\n${managerSandboxNote(dirs)}`,
        cwd: full ? cwd : await neutralCwd(),
        permission: cfg.permission,
        manager: { mcpConfig: mcp.file, servers: mcp.servers, addDirs: full ? addDirs : [], commands, context7: useCtx7, figma: useFigma },
        agySettings,
        env
      });
    }
    return spawnEngine(route.engine, {
      model: route.model, prompt, cwd, permission: "edits",
      manager: { mcpConfig: mcp.file, servers: mcp.servers, addDirs, readDirs: [skillDir()], commands, context7: useCtx7, figma: useFigma },
      env
    });
  }, (ok, out) => onDone(ok, out));
}

/**
 * Builds the prompt of an automatic manager run whose record is already inserted. On a throw the record is marked failed (not left
 * "running"), the automatic runs back off like after a failed run, and the error propagates to the tick (which logs it).
 */
export async function buildOrFail(runId: number, build: () => Promise<string>, onFail?: (st: Store, msg: string) => void): Promise<string> {
  try { return await build(); }
  catch (e) {
    await failUnstartedRun(runId, e, onFail);
    startManagerBackoff();
    throw e;
  }
}
