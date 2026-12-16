/**
 * Live view of what the agents change: a file list + unified diffs per "source", and a static preview of a source's folder.
 * Sources: `proj:<name>` = a project's working tree; `run:<id>` = one worker run (its git worktree if it still exists,
 * otherwise its branch). Everything is read-only; git runs only in folders that come from the state file, never from request input,
 * and a requested file must appear in the computed change list.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { State } from "./store.js";

export interface Source {
  dir: string; base: string | null; head: string | null; git: boolean; live: boolean; label: string;
  /** A run that works directly in the project folder (no worktree): only show files touched after it started, not the whole uncommitted tree. */
  sinceMs?: number;
}
export interface ChangedFile { path: string; status: string; add: number; del: number; mtime: number }

const MAX_FILES = 300;
const MAX_DIFF = 200_000;
const MAX_UNTRACKED = 1_000_000;

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile("git", ["-c", "core.quotepath=false", ...args], { cwd, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20_000 },
      (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).toString().trim())) : resolve(stdout.toString()))));
}
const exists = async (p: string) => { try { await fs.stat(p); return true; } catch { return false; } };
const isGit = async (dir: string) => { try { await git(dir, ["rev-parse", "--is-inside-work-tree"]); return true; } catch { return false; } };

export async function resolveSource(s: Pick<State, "projects" | "runs">, src: string): Promise<Source | { error: string }> {
  const m = /^(proj|run):(.+)$/.exec(src);
  if (!m) return { error: "Geçersiz kaynak." };
  if (m[1] === "proj") {
    const p = s.projects[m[2]!];
    if (!p) return { error: "Proje bulunamadı." };
    if (!(await exists(p.path))) return { error: "Proje klasörü bulunamadı: " + p.path };
    return { dir: p.path, base: null, head: null, git: await isGit(p.path), live: true, label: p.name };
  }
  const run = s.runs.find(r => r.id === Number(m[2]) && r.kind === "worker");
  if (!run) return { error: "Çalışma bulunamadı." };
  const proj = run.project ? s.projects[run.project] : undefined;
  const running = run.status === "running";
  const label = `#${run.taskId} · çalışma ${run.id}`;
  if (run.workdir && (await exists(run.workdir))) {
    if (proj && run.workdir !== proj.path && run.baseCommit) return { dir: run.workdir, base: run.baseCommit, head: null, git: true, live: running, label };
    const since = Date.parse(run.startedAt);
    return { dir: run.workdir, base: null, head: null, git: await isGit(run.workdir), live: running, label, ...(Number.isFinite(since) ? { sinceMs: since - 2000 } : {}) };
  }
  if (proj && run.branch && run.baseCommit && (await exists(proj.path))) {
    try { await git(proj.path, ["rev-parse", "--verify", "--quiet", run.branch]); } catch { return { error: "Dal ve çalışma klasörü artık yok: " + run.branch }; }
    return { dir: proj.path, base: run.baseCommit, head: run.branch, git: true, live: false, label };
  }
  return { error: "Bu çalışmanın klasörü artık yok." };
}

const revs = (src: Source) => (src.head ? [src.base ?? "HEAD", src.head] : [src.base ?? "HEAD"]);

export async function listChanges(src: Source): Promise<{ files: ChangedFile[]; truncated: boolean; note?: string }> {
  if (!src.git) return { files: [], truncated: false, note: "Bu klasör bir git deposu değil; değişiklik izleme için git gerekir (önizleme yine çalışır)." };
  const byPath = new Map<string, ChangedFile>();
  let note: string | undefined;
  try {
    const num = await git(src.dir, ["diff", "--no-renames", "--numstat", ...revs(src)]);
    const sta = await git(src.dir, ["diff", "--no-renames", "--name-status", ...revs(src)]);
    for (const line of num.split("\n")) {
      const [a, d, ...rest] = line.split("\t");
      const p = rest.join("\t");
      if (p) byPath.set(p, { path: p, status: "M", add: a === "-" ? 0 : Number(a) || 0, del: d === "-" ? 0 : Number(d) || 0, mtime: 0 });
    }
    for (const line of sta.split("\n")) {
      const [st, ...rest] = line.split("\t");
      const p = rest.join("\t");
      const f = byPath.get(p);
      if (f && st) f.status = st.charAt(0);
    }
  } catch (e) { note = "Karşılaştırma yapılamadı (henüz commit yok olabilir): " + (e as Error).message.slice(0, 160); }
  if (!src.head) {
    try {
      for (const p of (await git(src.dir, ["ls-files", "--others", "--exclude-standard"])).split("\n").filter(Boolean)) {
        let add = 0;
        try {
          const st = await fs.stat(path.join(src.dir, p));
          if (st.size <= MAX_UNTRACKED) { const buf = await fs.readFile(path.join(src.dir, p)); add = buf.includes(0) ? 0 : buf.toString("utf8").split("\n").length; }
        } catch { /* gone */ }
        byPath.set(p, { path: p, status: "?", add, del: 0, mtime: 0 });
      }
    } catch { /* ignore */ }
    for (const f of byPath.values()) if (f.status !== "D") { try { f.mtime = Math.floor((await fs.stat(path.join(src.dir, f.path))).mtimeMs); } catch { /* deleted meanwhile */ } }
  }
  let files = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  if (src.sinceMs) files = files.filter(f => f.mtime >= src.sinceMs!); // deleted files have no mtime and are dropped here
  return { files: files.slice(0, MAX_FILES), truncated: files.length > MAX_FILES, ...(note ? { note } : {}) };
}

export async function fileDiff(src: Source, file: string): Promise<{ diff: string; truncated: boolean } | { error: string }> {
  const { files } = await listChanges(src);
  const f = files.find(x => x.path === file);
  if (!f) return { error: "Bu dosya değişiklik listesinde yok." };
  let text: string;
  if (f.status === "?") {
    try {
      const buf = await fs.readFile(path.join(src.dir, f.path));
      if (buf.includes(0)) return { diff: `(ikili dosya, ${buf.length} bayt)`, truncated: false };
      const lines = buf.toString("utf8").replace(/\r\n/g, "\n").split("\n");
      text = `--- /dev/null\n+++ b/${f.path}\n@@ -0,0 +1,${lines.length} @@\n` + lines.map(l => "+" + l).join("\n");
    } catch (e) { return { error: (e as Error).message }; }
  } else {
    try { text = await git(src.dir, ["diff", "--no-renames", ...revs(src), "--", f.path]); } catch (e) { return { error: (e as Error).message }; }
  }
  return text.length > MAX_DIFF ? { diff: text.slice(0, MAX_DIFF), truncated: true } : { diff: text, truncated: false };
}

// ------------------------------------------------------------------ preview ----

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8", ".map": "application/json", ".wasm": "application/wasm", ".md": "text/plain; charset=utf-8"
};

const SKIP_DIRS = new Set(["node_modules", "bin", "obj", ".git", ".vs", ".idea", "packages", ".collab", ".agentcommander"]);
const WEB_ROOT_NAMES = ["wwwroot", "public", "dist", "build", "static", "docs"];

/** Breadth-first search for directories (depth ≤ 4, at most 3000 entries) whose name satisfies `want`. */
async function findDirs(root: string, want: (name: string) => boolean, depth = 4): Promise<string[]> {
  const out: string[] = [];
  let level = [root], seen = 0;
  for (let d = 0; d <= depth && level.length; d++) {
    const next: string[] = [];
    for (const dir of level) {
      let ents: import("node:fs").Dirent[] = [];
      try { ents = await fs.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (!e.isDirectory() || SKIP_DIRS.has(e.name) || ++seen > 3000) continue;
        const full = path.join(dir, e.name);
        if (want(e.name)) out.push(full);
        next.push(full);
      }
    }
    level = next;
  }
  return out;
}

/**
 * Which folder should the preview server serve for a project/worktree? The root if it has an index.html, otherwise the first common web
 * root (wwwroot, public, dist…) that has one. Also looks for the address a .NET app announces in Properties/launchSettings.json.
 */
export async function previewInfo(dir: string): Promise<{ root: string; hasIndex: boolean; suggestedUrl?: string }> {
  let root = dir, hasIndex = await exists(path.join(dir, "index.html"));
  if (!hasIndex) {
    const cands = (await findDirs(dir, n => WEB_ROOT_NAMES.includes(n.toLowerCase())))
      .sort((a, b) => WEB_ROOT_NAMES.indexOf(path.basename(a).toLowerCase()) - WEB_ROOT_NAMES.indexOf(path.basename(b).toLowerCase()) || a.length - b.length);
    for (const c of cands) if (await exists(path.join(c, "index.html"))) { root = c; hasIndex = true; break; }
  }
  let suggestedUrl: string | undefined;
  for (const p of await findDirs(dir, n => n === "Properties")) {
    try {
      const j = JSON.parse((await fs.readFile(path.join(p, "launchSettings.json"), "utf8")).replace(/^\uFEFF/, "")) as { profiles?: Record<string, { applicationUrl?: string }> };
      const url = Object.values(j.profiles ?? {}).map(x => x.applicationUrl).find(Boolean)?.split(";")[0];
      if (url && /^https?:\/\//i.test(url)) { suggestedUrl = url; break; }
    } catch { /* no or unreadable launchSettings */ }
  }
  return { root, hasIndex, ...(suggestedUrl ? { suggestedUrl } : {}) };
}

/**
 * Static file for the preview server: `pathname` is resolved inside `dir` only. Extension-less paths that do not exist fall back to
 * index.html (single-page apps), directories serve their index.html. Dot-files and dot-folders (.env, .git, …; only .well-known
 * is served) and any path escape are refused, including one through a symlink: the real path must stay inside the real root.
 */
export async function staticFile(dir: string, pathname: string): Promise<{ status: number; type: string; body: Buffer }> {
  const miss = (status: number, msg: string) => ({ status, type: "text/plain; charset=utf-8", body: Buffer.from(msg) });
  const segs: string[] = [];
  for (const raw of pathname.split("/")) {
    let seg: string;
    try { seg = decodeURIComponent(raw); } catch { return miss(400, "Bad request"); }
    if (seg === "") continue;
    // eslint-disable-next-line no-control-regex -- NUL byte is rejected on purpose
    if ((seg.startsWith(".") && seg.toLowerCase() !== ".well-known") || /[\\/:\x00]/.test(seg)) return miss(403, "Forbidden");
    segs.push(seg);
  }
  const root = path.resolve(dir);
  let file = path.resolve(root, ...segs);
  if (file !== root && !file.startsWith(root + path.sep)) return miss(403, "Forbidden");
  let st: import("node:fs").Stats | null = null;
  try { st = await fs.stat(file); } catch { st = null; }
  if (st?.isDirectory()) file = path.join(file, "index.html");
  else if (!st && !path.extname(file)) file = path.join(root, "index.html");
  try {
    const realRoot = await fs.realpath(root);
    const real = await fs.realpath(file);
    if (real !== realRoot && !real.startsWith(realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep)) return miss(403, "Forbidden");
    if (path.relative(realRoot, real).split(path.sep).some(seg => seg.startsWith(".") && seg.toLowerCase() !== ".well-known")) return miss(403, "Forbidden");
    file = real;
    const fst = await fs.stat(file);
    if (!fst.isFile() || fst.size > 25 * 1024 * 1024) return miss(404, "Dosya yok.");
    return { status: 200, type: TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", body: await fs.readFile(file) };
  } catch { return miss(404, segs.length ? "Dosya yok: /" + segs.join("/") : "Bu klasörde statik bir index.html yok. Uygulamayı çalıştırıp adresini (örn. http://127.0.0.1:5080) panelin üstündeki adres kutusuna yazın."); }
}
