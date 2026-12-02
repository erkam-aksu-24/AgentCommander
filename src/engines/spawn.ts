/** Shared headless process spawner with capped combined tail and optional stdout capture. */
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
