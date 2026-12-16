/** Engine status checks (cached 60 s) and login windows (one open window per engine). */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { resolveCodexJs } from "./codex.js";
import { getEngine } from "./index.js";
import type { EngineStatus } from "./types.js";
import { t } from "../i18n/index.js";

const STATUS_TTL_MS = 60_000;

/** Opens `exe args` for the user to sign in and calls `onEnd` (possibly more than once) when that process is gone. */
type LoginLauncher = (exe: string, args: string[], onEnd: () => void) => void;

const cache = new Map<string, { at: number; status: Promise<EngineStatus> }>();
const logins = new Set<string>();

/**
 * Command that shows `exe args` in a new visible console window. Windows: `cmd.exe /d /c start "<title>" /wait "<exe>" args…`,
 * where /wait keeps cmd.exe alive until the window closes, so the panel knows when the login window is gone.
 * `start` would run a .cmd shim under `cmd /K` and keep the window open after the login ends, so a shim with a known JS entry
 * (the one Codex runs use) is started as node + that entry instead. Elsewhere: the command itself.
 */
export function consoleCommand(exe: string, args: string[]): { cmd: string; args: string[] } {
  if (process.platform !== "win32") return { cmd: exe, args };
  const js = resolveCodexJs(exe);
  const target = js ? [process.execPath, js] : [exe];
  return { cmd: "cmd.exe", args: ["/d", "/c", "start", `"${t("http.engines.loginTitle")}"`, "/wait", ...target.map(t => `"${t}"`), ...args] };
}

/** Runs the login command in its own console. The panel never reads its input or output; it only waits for it to end. */
const openConsole: LoginLauncher = (exe, args, onEnd) => {
  const c = consoleCommand(exe, args);
  const child = spawn(c.cmd, c.args, { detached: true, stdio: "ignore", windowsVerbatimArguments: true });
  child.once("error", onEnd);
  child.once("exit", onEnd);
  child.unref();
};
let launcher: LoginLauncher = openConsole;

/** Replaces the login launcher in tests (fake engines open nothing); pass null to restore the real one. */
export function setLoginLauncherForTest(fn: LoginLauncher | null): void {
  launcher = fn ?? openConsole;
}

/** The engine's status, cached for 60 s (`force` skips the cache; so does an open login window). Unknown ids are "missing". */
export function engineStatus(id: string, force = false): Promise<EngineStatus> {
  const engine = getEngine(id);
  if (!engine) return Promise.resolve({ state: "missing" });
  const hit = cache.get(id);
  if (hit && !force && !logins.has(id) && Date.now() - hit.at < STATUS_TTL_MS) return hit.status;
  // A failed check is a status, never a cached rejection: no exe means "missing", anything else "logged-out".
  const status = engine.status().catch((): EngineStatus => {
    const exe = engine.exe();
    return path.isAbsolute(exe) && !existsSync(exe) ? { state: "missing" } : { state: "logged-out" };
  });
  cache.set(id, { at: Date.now(), status });
  return status;
}

/** Opens the engine's own login command in a visible console window, at most one per engine until that window's process ends. */
export async function startLogin(id: string): Promise<"started" | "busy" | "missing" | "unknown"> {
  const engine = getEngine(id);
  if (!engine) return "unknown";
  if (logins.has(id)) return "busy";
  logins.add(id);
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    logins.delete(id);
    cache.delete(id); // the next read sees the result of the login
  };
  try {
    if ((await engineStatus(id)).state === "missing") {
      end();
      return "missing";
    }
    launcher(engine.exe(), engine.loginCommand(), end);
    return "started";
  } catch (e) {
    end();
    throw e;
  }
}
