/**
 * Process-tree helpers shared by the dispatcher (engine runs) and the dev servers.
 * POSIX: children are spawned `detached` (own process group; engines/spawn.ts spawnBuilt, devserver spawnPm), so the whole group is signalled with kill(-pid).
 * Windows: `taskkill /T /F` ends the process and its children.
 */
import { execFile, execFileSync, type ChildProcess } from "node:child_process";
import { runShort } from "./engines/spawn.js";

/**
 * Ends `target` (a child or a bare pid) and its descendants. `sync` is for process exit, where an async taskkill would never run.
 * Never throws; a process that is already gone is ignored.
 */
export function killTree(target: ChildProcess | number, opts: { sync?: boolean; signal?: NodeJS.Signals } = {}): void {
  const child = typeof target === "number" ? undefined : target;
  const pid = typeof target === "number" ? target : target.pid;
  if (!pid || pid === process.pid) return;
  if (child && (child.exitCode !== null || child.signalCode !== null)) return;
  const signal = opts.signal ?? "SIGKILL";
  if (process.platform === "win32") {
    const args = ["/pid", String(pid), "/T", "/F"];
    if (opts.sync) { try { execFileSync("taskkill", args, { windowsHide: true, stdio: "ignore" }); } catch { /* already gone */ } }
    else execFile("taskkill", args, { windowsHide: true }, () => undefined);
    return;
  }
  try { process.kill(-pid, signal); return; } catch { /* not a group leader (spawned without detach) or gone */ }
  try { if (child) child.kill(signal); else process.kill(pid, signal); } catch { /* gone */ }
}

/** The command line of a live process, or null when it is not running / cannot be read. Best effort, bounded by a short timeout. */
export async function processCommandLine(pid: number): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try { process.kill(pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") return null; }
  const r = process.platform === "win32"
    ? await runShort("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], 8000)
    : await runShort("ps", ["-p", String(pid), "-o", "command="], 4000);
  const out = r.code === 0 ? r.stdout.trim() : "";
  return out || null;
}

/**
 * Startup recovery: a run recorded as "running" by a previous dashboard process may have left its engine alive (detached group).
 * Kills it only when the pid is not ours and its command line still mentions the engine (guards against pid reuse). Returns true if killed.
 */
export async function killStaleRun(pid: number | undefined, engineHint: string | undefined): Promise<boolean> {
  if (!pid || pid === process.pid || pid === process.ppid || !engineHint) return false;
  const cmd = await processCommandLine(pid).catch(() => null);
  if (!cmd || !cmd.toLowerCase().includes(engineHint.toLowerCase())) return false;
  killTree(pid);
  return true;
}
