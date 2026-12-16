/** Shared process helpers: headless run spawner (capped combined tail, optional stdout capture) and a short status-command runner. */
import { spawn, type ChildProcess } from "node:child_process";
import type { BuiltArgs } from "./types.js";

export const OUTPUT_CAP = 20_000;
export const INTERVIEW_OUT_CAP = 300_000;

export interface BuiltProcess {
  child: ChildProcess;
  read(): string;
  stdout(): string;
}

/** Merges optional per-run env maps (`b` wins on conflict), returning undefined when both are omitted. */
export function mergeEnv(a?: Record<string, string>, b?: Record<string, string>): Record<string, string> | undefined {
  return a || b ? { ...a, ...b } : undefined;
}

/**
 * Spawns `exe` without a shell, piping optional stdin and buffering a capped tail (+ optional stdout).
 * `verbatim` passes the args unquoted (Windows `cmd.exe /d /s /c "<line>"` with a pre-escaped line).
 */
export function spawnBuilt(
  exe: string, built: BuiltArgs, cwd: string, captureStdout: boolean, verbatim = false, env?: Record<string, string>
): BuiltProcess {
  const child = spawn(exe, built.args, {
    cwd,
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments: verbatim,
    // POSIX: own process group, so stopping a run (proctree.killTree) also ends the tools the engine started
    detached: process.platform !== "win32",
    stdio: [built.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
    ...(env !== undefined ? { env: { ...process.env, ...env } } : {})
  });
  if (built.stdin !== undefined) {
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(built.stdin, "utf8");
  }
  let tail = "";
  const outChunks: Buffer[] = [];
  let outBytes = 0;
  const onData = (b: Buffer) => { tail = (tail + b.toString("utf8")).slice(-OUTPUT_CAP); };
  child.stdout!.on("data", (b: Buffer) => {
    onData(b);
    if (captureStdout && outBytes < INTERVIEW_OUT_CAP) {
      const slice = outBytes + b.length <= INTERVIEW_OUT_CAP ? b : b.subarray(0, INTERVIEW_OUT_CAP - outBytes);
      outChunks.push(slice);
      outBytes += slice.length;
    }
  });
  child.stderr!.on("data", onData);
  return {
    child,
    read: () => tail,
    stdout: () => Buffer.concat(outChunks).toString("utf8")
  };
}

export const SHORT_CAP = 4096;

export interface ShortRun { code: number | null; stdout: string; stderr: string; errCode?: string }

/**
 * Runs a short hidden command (e.g. a status check) without a shell and resolves, never rejects, with its exit code and up to
 * `maxOut` bytes (default `SHORT_CAP`) of each stream. A spawn error yields `errCode` (ENOENT = not installed); after `timeoutMs`
 * the process is killed and `code` is null.
 */
export function runShort(exe: string, args: string[], timeoutMs: number, verbatim = false, maxOut = SHORT_CAP): Promise<ShortRun> {
  return new Promise(resolve => {
    const cap = maxOut > 0 ? maxOut : 0;
    const collect = () => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      return {
        push: (b: Buffer) => {
          if (bytes >= cap) return;
          const slice = bytes + b.length <= cap ? b : b.subarray(0, cap - bytes);
          chunks.push(slice);
          bytes += slice.length;
        },
        text: () => Buffer.concat(chunks, bytes).toString("utf8")
      };
    };
    const out = collect();
    const err = collect();
    let done = false;
    // eslint-disable-next-line prefer-const -- assigned after finish() is defined; finish may run first (catch path)
    let timer: NodeJS.Timeout | undefined;
    const finish = (code: number | null, errCode?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout: out.text(), stderr: err.text(), ...(errCode ? { errCode } : {}) });
    };
    let child: ChildProcess;
    try {
      child = spawn(exe, args, { shell: false, windowsHide: true, windowsVerbatimArguments: verbatim, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return finish(null, (e as NodeJS.ErrnoException).code ?? "ERR");
    }
    timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish(null);
    }, timeoutMs);
    child.stdout!.on("data", out.push);
    child.stderr!.on("data", err.push);
    child.once("error", (e: NodeJS.ErrnoException) => finish(null, e.code));
    child.once("close", code => finish(code));
  });
}
