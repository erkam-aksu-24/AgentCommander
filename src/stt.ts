/**
 * Local speech-to-text for the dashboard microphone: a long-lived Python worker (stt/server.py, faster-whisper)
 * started on first use so the model stays loaded. The page records audio, POSTs it to /api/transcribe, and gets text back.
 * When the worker is missing or fails, the page falls back to the browser's own speech recognition.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { t } from "./i18n/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PY = process.env.STT_PYTHON ?? path.join(ROOT, "stt", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const SCRIPT = path.join(ROOT, "stt", "server.py");
const REQ_TIMEOUT_MS = 120_000;

/** Words Whisper should prefer (English terms spoken inside Turkish, product names). */
const PROMPT = "Ajan komuta merkezi. commit, push, pull, merge, branch, build, deploy, test, review, worker, task, skill, git, rebase, diff, stash, checkout, reset, pipeline, localhost, dashboard, Claude, Sonnet, Opus, Haiku, Gemini, Antigravity, Flash, Neon, Hydrogen.";

type Pending = { resolve: (t: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
let child: ChildProcess | null = null;
let state: "off" | "starting" | "ready" | "failed" = "off";
let device = "", lastError = "";
let readyWaiters: Array<(ok: boolean) => void> = [];
const pending = new Map<number, Pending>();
let nextId = 1;

export const sttInstalled = () => existsSync(PY) && existsSync(SCRIPT);

export function sttStatus() {
  return { available: sttInstalled() && state !== "failed", state, device, error: lastError || undefined };
}

function settle(ok: boolean) { const w = readyWaiters; readyWaiters = []; w.forEach(f => f(ok)); }

/** Starts the worker if it is not running. Resolves true once the model is loaded. */
export function sttStart(): Promise<boolean> {
  if (state === "ready") return Promise.resolve(true);
  if (!sttInstalled()) return Promise.resolve(false);
  const p = new Promise<boolean>(r => readyWaiters.push(r));
  if (state === "starting") return p;
  state = "starting"; lastError = "";
  const c = spawn(PY, ["-u", SCRIPT], { cwd: path.dirname(SCRIPT), windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  child = c;
  let buf = "";
  c.stdout!.on("data", (d: Buffer) => {
    buf += d.toString("utf8");
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg: { ready?: boolean; device?: string; error?: string; id?: number; text?: string };
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.ready !== undefined) {
        if (msg.ready) { state = "ready"; device = msg.device ?? ""; settle(true); }
        else { state = "failed"; lastError = msg.error ?? t("http.stt.modelLoadFailed"); settle(false); }
        continue;
      }
      const pd = msg.id !== undefined ? pending.get(msg.id) : undefined;
      if (!pd) continue;
      pending.delete(msg.id!); clearTimeout(pd.timer);
      if (msg.error) pd.reject(new Error(msg.error)); else pd.resolve(msg.text ?? "");
    }
  });
  let errTail = "";
  c.stderr!.on("data", (d: Buffer) => { errTail = (errTail + d.toString("utf8")).slice(-2000); });
  const down = (why: string) => {
    if (child !== c) return;
    child = null;
    const wasStarting = state === "starting";
    state = wasStarting ? "failed" : "off"; // a crash after start just restarts on the next request
    if (wasStarting) lastError = why || errTail.trim().split("\n").pop() || t("http.stt.startFailed");
    settle(false);
    for (const [id, pd] of pending) { clearTimeout(pd.timer); pd.reject(new Error(t("http.stt.closed"))); pending.delete(id); }
  };
  c.on("error", e => down(e.message));
  c.on("exit", () => down(""));
  return p;
}

/** Transcribes one recorded clip (webm/ogg/wav bytes). `fast` = live preview while still speaking (quicker, slightly less accurate). */
export async function transcribe(audio: Buffer, ext = "webm", fast = false): Promise<string> {
  if (!(await sttStart()) || !child) throw new Error(lastError || t("http.stt.notReady"));
  // The worker handles one clip at a time. A live preview must never queue in front of a final clip,
  // and on CPU (~2x slower than real time) previews only pile up, so skip them there.
  if (fast && (device === "cpu" || pending.size > 0)) return "";
  const dir = await mkdtemp(path.join(os.tmpdir(), "collab-stt-"));
  const file = path.join(dir, `clip.${ext}`);
  try {
    await writeFile(file, audio);
    const id = nextId++;
    const text = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(t("http.stt.timeout"))); }, REQ_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      child!.stdin!.write(JSON.stringify({ id, path: file, prompt: PROMPT, fast }) + "\n");
    });
    return text;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function sttStop() { if (child) { child.stdin?.end(); child.kill(); child = null; } state = state === "failed" ? "failed" : "off"; }
