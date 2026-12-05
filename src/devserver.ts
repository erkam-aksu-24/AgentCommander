/**
 * Dev servers for the live preview: detects a project's dev command from its package.json (dev/start/serve/preview script and the package
 * manager from its lockfile), starts it on a free port in the source folder and finds the address it serves from its output.
 * One server per preview source (`proj:<name>` / `run:<id>`). Only script names that exist in the folder's package.json can be run; the
 * command line is built here, never taken from request input.
 */
import { spawn, execFile, execFileSync, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import net from "node:net";
import path from "node:path";

export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";
export type Framework = "vite" | "next" | "nuxt" | "astro" | "sveltekit" | "cra" | "angular" | "remix" | "unknown";

export interface DevDetect {
  ok: boolean;
  /** Why no dev command was found (no package.json, no suitable script). */
  reason?: string;
  pm: PackageManager;
  framework: Framework;
  /** Runnable script names from package.json, best first. */
  scripts: string[];
  /** The script the panel should offer by default. */
  script: string;
  /** node_modules missing: the command will most likely fail until the dependencies are installed. */
  needsInstall: boolean;
}

export type DevState = "starting" | "running" | "exited" | "error";

export interface DevStatus {
  state: DevState;
  script: string;
  command: string;
  port: number;
  url: string;
  startedAt: number;
  exitCode: number | null;
  log: string;
}

const PREFERRED = ["dev", "start", "serve", "preview", "develop"];
const LOG_CAP = 16_000;
const START_TIMEOUT_MS = 90_000;
const PORT_FROM = 5173;
const PORT_TO = 5299;

// Default ports per framework (used only to choose a free port in a familiar range).
const DEFAULT_PORT: Record<Framework, number> = {
  vite: 5173, sveltekit: 5173, remix: 5173, astro: 4321, next: 3000, nuxt: 3000, cra: 3000, angular: 4200, unknown: 5173
};

const exists = async (p: string) => { try { await fs.stat(p); return true; } catch { return false; } };

async function readPkg(dir: string): Promise<{ scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null> {
  try { return JSON.parse((await fs.readFile(path.join(dir, "package.json"), "utf8")).replace(/^﻿/, "")); } catch { return null; }
}

async function detectPm(dir: string): Promise<PackageManager> {
  if (await exists(path.join(dir, "pnpm-lock.yaml"))) return "pnpm";
  if (await exists(path.join(dir, "yarn.lock"))) return "yarn";
  if ((await exists(path.join(dir, "bun.lockb"))) || (await exists(path.join(dir, "bun.lock")))) return "bun";
  return "npm";
}

/** Framework from the script text first (what actually runs), then from the dependencies. */
export function detectFramework(scriptCmd: string, deps: Record<string, string>): Framework {
  const s = scriptCmd.toLowerCase();
  if (/\bnext\b/.test(s)) return "next";
  if (/\bnuxi?\b/.test(s)) return "nuxt";
  if (/\bastro\b/.test(s)) return "astro";
  if (/\bremix\b/.test(s)) return "remix";
  if (/\breact-scripts\b/.test(s)) return "cra";
  if (/\bng\s+serve\b/.test(s)) return "angular";
  if (/\bvite\b/.test(s)) return deps["@sveltejs/kit"] ? "sveltekit" : "vite";
  if (deps.next) return "next";
  if (deps.nuxt) return "nuxt";
  if (deps.astro) return "astro";
  if (deps["@sveltejs/kit"]) return "sveltekit";
  if (deps["react-scripts"]) return "cra";
  if (deps["@angular/cli"]) return "angular";
  if (deps.vite) return "vite";
  return "unknown";
}

export async function detectDev(dir: string): Promise<DevDetect> {
  const pm = await detectPm(dir);
  const pkg = await readPkg(dir);
  const none = (reason: string): DevDetect => ({ ok: false, reason, pm, framework: "unknown", scripts: [], script: "", needsInstall: false });
  if (!pkg) return none("Bu klasörde package.json yok; dev sunucusu yalnızca Node projelerinde başlatılabilir.");
  const all = Object.keys(pkg.scripts ?? {}).filter(n => /^[\w:.-]{1,60}$/.test(n));
  const scripts = [...PREFERRED.filter(n => all.includes(n)), ...all.filter(n => !PREFERRED.includes(n) && /dev|serve|start/i.test(n))];
  if (!scripts.length) return none("package.json içinde dev/start/serve betiği yok.");
  const script = scripts[0]!;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  return {
    ok: true, pm, scripts, script,
    framework: detectFramework(pkg.scripts?.[script] ?? "", deps),
    needsInstall: !(await exists(path.join(dir, "node_modules")))
  };
}

/** Arguments that pin the port (and host) for frameworks whose CLI takes a flag; CRA/unknown rely on the PORT env variable. */
export function portArgs(fw: Framework, port: number): string[] {
  switch (fw) {
    case "vite": case "sveltekit": case "remix": return ["--port", String(port), "--strictPort", "--host", "127.0.0.1"];
    case "astro": return ["--port", String(port), "--host", "127.0.0.1"];
    case "next": return ["-p", String(port), "-H", "127.0.0.1"];
    case "nuxt": return ["--port", String(port), "--host", "127.0.0.1"];
    case "angular": return ["--port", String(port), "--host", "127.0.0.1"];
    default: return [];
  }
}

/** `<pm> run <script> [--] <extra>`: npm needs `--` to forward flags; pnpm/yarn/bun forward them as they are. */
export function pmArgs(pm: PackageManager, script: string, extra: string[]): string[] {
  if (pm === "npm") return ["run", script, ...(extra.length ? ["--", ...extra] : [])];
  return ["run", script, ...extra];
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** First local http(s) address printed by a dev server ("Local: http://localhost:5173/", "ready - started server on 0.0.0.0:3000"…). */
export function findUrl(text: string): { url: string; port: number } | null {
  const t = text.replace(ANSI, "");
  const m = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})[^\s'"]*/i.exec(t);
  if (!m) return null;
  const port = Number(m[1]);
  const url = m[0].replace(/0\.0\.0\.0|\[::1?\]/, "127.0.0.1").replace(/[.,;)]+$/, "");
  return { url: url.replace(/^https?:\/\/[^/]+/, "") ? url : url + "/", port };
}

function portFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

function portOpen(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const s = net.connect({ port, host: "127.0.0.1" });
    const done = (v: boolean) => { s.destroy(); resolve(v); };
    s.setTimeout(800, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

async function freePort(prefer: number, taken: Set<number>): Promise<number> {
  const order = [prefer, ...Array.from({ length: PORT_TO - PORT_FROM + 1 }, (_, i) => PORT_FROM + i)];
  for (const p of order) if (!taken.has(p) && (await portFree(p))) return p;
  throw new Error("Boş port bulunamadı.");
}

interface Proc { child: ChildProcess; status: DevStatus; dir: string; timer?: NodeJS.Timeout }
const procs = new Map<string, Proc>();

/** `sync` is for process exit, where an async taskkill would never run. */
function killTree(child: ChildProcess, sync = false) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    const args = ["/pid", String(child.pid), "/T", "/F"];
    if (sync) { try { execFileSync("taskkill", args, { windowsHide: true, stdio: "ignore" }); } catch { /* already gone */ } }
    else execFile("taskkill", args, { windowsHide: true }, () => undefined);
  }
  else { try { process.kill(-child.pid, "SIGTERM"); } catch { try { child.kill("SIGTERM"); } catch { /* gone */ } } }
}

/** Windows: npm/pnpm/yarn are .cmd shims, so run them through cmd.exe with a pre-quoted line (args here are built, never user text). */
function spawnPm(pm: PackageManager, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const opts = { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] as ["ignore", "pipe", "pipe"] };
  if (process.platform === "win32") {
    const line = [pm, ...args].map(a => (/^[\w:.\-/=]+$/.test(a) ? a : `"${a.replace(/"/g, '""')}"`)).join(" ");
    return spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${line}"`], { ...opts, windowsVerbatimArguments: true });
  }
  return spawn(pm, args, { ...opts, detached: true });
}

export function devStatus(src: string): DevStatus | null {
  const p = procs.get(src);
  return p ? { ...p.status } : null;
}

export async function startDev(src: string, dir: string, script?: string): Promise<DevStatus> {
  const cur = procs.get(src);
  if (cur && (cur.status.state === "starting" || cur.status.state === "running")) return { ...cur.status };
  const det = await detectDev(dir);
  if (!det.ok) throw new Error(det.reason);
  const name = script && det.scripts.includes(script) ? script : det.script;
  if (script && name !== script) throw new Error(`"${script}" betiği package.json içinde yok.`);
  const pkg = await readPkg(dir);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const fw = detectFramework(pkg?.scripts?.[name] ?? "", deps);
  const taken = new Set([...procs.values()].filter(p => p.status.state === "starting" || p.status.state === "running").map(p => p.status.port));
  const port = await freePort(DEFAULT_PORT[fw], taken);
  const args = pmArgs(det.pm, name, portArgs(fw, port));
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), HOST: "127.0.0.1", BROWSER: "none", FORCE_COLOR: "0", NO_COLOR: "1" };
  const status: DevStatus = {
    state: "starting", script: name, command: [det.pm, ...args].join(" "), port, url: "", startedAt: Date.now(), exitCode: null,
    log: det.needsInstall ? `Uyarı: node_modules yok. Komut başarısız olursa önce "${det.pm} install" çalıştırın.\n` : ""
  };
  const child = spawnPm(det.pm, args, dir, env);
  const proc: Proc = { child, status, dir };
  procs.set(src, proc);

  const onData = (b: Buffer) => {
    status.log = (status.log + b.toString("utf8").replace(ANSI, "")).slice(-LOG_CAP);
    if (status.state !== "starting") return;
    const hit = findUrl(status.log);
    if (hit) { status.port = hit.port; status.url = hit.url; status.state = "running"; }
  };
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);
  child.on("error", e => { status.state = "error"; status.log += `\n${e.message}\n`; });
  child.on("exit", code => {
    status.exitCode = code;
    if (status.state !== "error") status.state = "exited";
    if (proc.timer) clearInterval(proc.timer);
  });
  // Some servers print no URL (or a remote one): fall back to probing the port we asked for.
  proc.timer = setInterval(async () => {
    if (status.state !== "starting") { clearInterval(proc.timer); return; }
    if (await portOpen(port)) { status.url = `http://127.0.0.1:${port}/`; status.state = "running"; clearInterval(proc.timer); return; }
    if (Date.now() - status.startedAt > START_TIMEOUT_MS) {
      status.log += `\n${START_TIMEOUT_MS / 1000} sn içinde bir adres bulunamadı. Çıktıyı kontrol edin.\n`;
      clearInterval(proc.timer);
    }
  }, 1500);
  proc.timer.unref();
  return { ...status };
}

export function stopDev(src: string, sync = false): boolean {
  const p = procs.get(src);
  if (!p) return false;
  killTree(p.child, sync);
  if (p.timer) clearInterval(p.timer);
  procs.delete(src);
  return true;
}

export function stopAllDev() {
  for (const src of [...procs.keys()]) stopDev(src, true);
}
