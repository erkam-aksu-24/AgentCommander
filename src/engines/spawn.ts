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

/** Spawns `exe` without a shell, piping optional stdin and buffering a capped tail (+ optional stdout). */
export function spawnBuilt(exe: string, built: BuiltArgs, cwd: string, captureStdout: boolean): BuiltProcess {
  const child = spawn(exe, built.args, {
    cwd,
    shell: false,
    windowsHide: true,
    stdio: [built.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"]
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

const SHORT_CAP = 4096;

export interface ShortRun { code: number | null; stdout: string; stderr: string; errCode?: string }

/**
 * Runs a short hidden command (e.g. a status check) without a shell and resolves, never rejects, with its exit code and the first
 * few KB of output. A spawn error yields `errCode` (ENOENT = not installed); after `timeoutMs` the process is killed and `code` is null.
 */
export function runShort(exe: string, args: string[], timeoutMs: number, verbatim = false): Promise<ShortRun> {
  return new Promise(resolve => {
    let out = "";
    let err = "";
    let done = false;
    let timer: NodeJS.Timeout | undefined;
    const finish = (code: number | null, errCode?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err, ...(errCode ? { errCode } : {}) });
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
    child.stdout!.on("data", (b: Buffer) => { if (out.length < SHORT_CAP) out += b.toString("utf8"); });
    child.stderr!.on("data", (b: Buffer) => { if (err.length < SHORT_CAP) err += b.toString("utf8"); });
    child.once("error", (e: NodeJS.ErrnoException) => finish(null, e.code));
    child.once("close", code => finish(code));
  });
}
