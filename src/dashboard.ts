#!/usr/bin/env node
/**
 * Dashboard + dispatcher for the shared workspace (http://127.0.0.1:4777, localhost only).
 * Started by the desktop launcher (launcher/); `npm run dashboard` also works.
 *  - live board of tasks / messages / locks / notes, task details and run history
 *  - team table: difficulty levels 1-6 -> engine (Antigravity `agy` or Claude) + model, manager model, parallelism, safety switches
 *  - projects: folder, brief, uploaded requirement files (PDF/MD), "Plan" button (the manager writes the roadmap and creates leveled tasks)
 *  - the dispatcher that runs workers and the manager
 */
import http from "node:http";
import os from "node:os";
import { promises as fs, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COLLAB_DIR, longPath, readState, withState, depsCreateCycle, removeTask, TASK_STATUSES, LEVELS, type DraftTeam, type Engine, type InterviewDraft, type Profile, type TaskStatus } from "./store.js";
import { startDispatcher, stopRun, abandonTaskRuns, stopAll, isRunning, managerActive, startPlan, startInterviewTurn, listRequirementFiles, inboxDir, activeRunCount, setHoldNewWork } from "./dispatcher.js";
import { INTERVIEW_FILES, checkDraftTeams, checkInterviewFiles, conflictingTeams, validateAnswers, writeInterviewFiles } from "./interview.js";
import { refreshModels, allQualified, parseQualified, validModel, CLAUDE_ALIASES } from "./models.js";
import { resolveWebFile } from "./webstatic.js";
import { pickFolder } from "./folderpick.js";
import { sttStatus, sttStart, sttStop, transcribe } from "./stt.js";
import { ensureAgyContext7 } from "./context7.js";
import { syncClaudeSkills, autoSyncClaudeSkills } from "./skillsync.js";
import { resolveSource, listChanges, fileDiff, staticFile, previewInfo } from "./changes.js";
import { checkTeam, readBridge, appendChannel, ensureBridge, peersOf, bridgeOwner } from "./teams.js";
import { saveSkill, deleteSkill, readSkillContent, SKILL_NAME_RE, MAX_SKILLS_PER_TASK } from "./skills.js";
import { addMessage, projectFile, readChatLines, restoreProjectChat, setChatFrom } from "./chat.js";

const PORT = Number(process.env.PORT ?? 4777);
const HUMAN = (process.env.HUMAN_NAME ?? "you").trim();
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const INDEX_JS = fileURLToPath(new URL("./index.js", import.meta.url)).replace(/\\/g, "/");
const RESERVED = new Set([HUMAN.toLowerCase(), "claude-code", "manager", "all", "dispatcher"]);
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,30}$/;
const PROJECT_RE = /^[\w. -]{1,60}$/;
const FILE_RE = /^[\w. ()-]{1,120}\.(md|markdown|txt|pdf|json|ya?ml|csv)$/i;
const MODEL_LABEL_RE = /^[A-Za-z0-9._:/ ()+-]{1,80}$/; // manual (IDE) profiles: a free label like "Orchestrator (Argon)"
const MAX_UPLOAD = 25 * 1024 * 1024;
const DISPLAY_NAME = (process.env.DISPLAY_NAME ?? os.userInfo().username).trim() || HUMAN;
const PRIORITIES = ["low", "medium", "high", "critical"] as const;
const ASSET_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/assets");
const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "web");
const ASSET_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png" };
const VERSION = (() => {
  try {
    const v = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? "1.0.0";
    return v.split(".").slice(0, 2).join(".");
  } catch { return "1.0"; }
})();

/** Identifies this build (mtime of dist/dashboard.js) so the launcher can tell a stale server from a current one. */
const BUILD_ID = (() => { try { return Math.floor(statSync(fileURLToPath(import.meta.url)).mtimeMs); } catch { return 0; } })();

// Real CPU load (percent), sampled every 2s for the header metric.
let cpuPct = 0;
let lastCpu = os.cpus();
setInterval(() => {
  const now = os.cpus();
  let idle = 0, total = 0;
  now.forEach((c, i) => {
    const p = lastCpu[i];
    if (!p) return;
    total += Object.values(c.times).reduce((a, b) => a + b, 0) - Object.values(p.times).reduce((a, b) => a + b, 0);
    idle += c.times.idle - p.times.idle;
  });
  cpuPct = total > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - idle / total)))) : 0;
  lastCpu = now;
}, 2000).unref();

function send(res: http.ServerResponse, code: number, body: string, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}
const json = (res: http.ServerResponse, code: number, v: unknown) => send(res, code, JSON.stringify(v));
/** The page for an unknown address: same look as the panel, with a way back. */
const NOT_FOUND_PAGE = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sayfa bulunamadı · Ajan Komuta Merkezi</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e6edf3;font:400 15px/1.5 system-ui,sans-serif}main{text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px;font-weight:600}p{margin:6px 0;color:#9aa4b2}a{color:#a5b4fc}</style></head><body><main><h1>Sayfa bulunamadı</h1><p>Bu adres panelde yok.</p><p><a href="/">Panoya dön</a></p></main></body></html>`;

async function readBody(req: http.IncomingMessage, limit = 400_000): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error("body too large");
  }
  const v = raw ? JSON.parse(raw) : {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("expected a JSON object");
  return v as Record<string, unknown>;
}
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const bad = (res: http.ServerResponse, msg: string) => json(res, 400, { error: msg });

async function isGitRepo(dir: string): Promise<boolean> {
  try { await fs.stat(path.join(dir, ".git")); return true; } catch { return false; }
}

/**
 * Second, read-only listener (PORT+1) that serves the selected source's folder as a normal website. It is a different origin than the
 * dashboard, so a previewed page cannot call the dashboard API; only the dashboard may frame it (frame-ancestors).
 */
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? PORT + 1);
let previewDir = "", previewSrc = "", previewUp = false;
const previewServer = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${PREVIEW_PORT}` && host !== `localhost:${PREVIEW_PORT}`) return send(res, 403, "bad host", "text/plain");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "method not allowed", "text/plain");
    if (!previewDir) return send(res, 404, "Henüz bir önizleme kaynağı seçilmedi. Panelde Canlı sekmesinden seçin.", "text/plain; charset=utf-8");
    const u = new URL(req.url ?? "/", `http://${host}`);
    const r = await staticFile(previewDir, u.pathname);
    res.writeHead(r.status, { "Content-Type": r.type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `frame-ancestors http://127.0.0.1:${PORT} http://localhost:${PORT}` });
    res.end(req.method === "HEAD" ? undefined : r.body);
  } catch { send(res, 500, "error", "text/plain"); }
});
previewServer.on("error", e => { previewUp = false; console.error(`Preview server not started: ${e.message}`); });
previewServer.listen(PREVIEW_PORT, "127.0.0.1", () => { previewUp = true; });

const COMMAND_HELP = [
  "Komutlar (üst ajana gitmez, panel anında işler):",
  "/durum — panonun özeti",
  "/duraklat [simdi] — yeni iş başlatmayı durdurur; 'simdi' çalışanları da durdurur",
  "/devam — devam ettirir",
  "/planla <proje> — projeyi üst ajana planlatır",
  "/triyaj — engelli görevleri üst ajana yeniden inceletir",
  "/yeniden <görev no> — görevi yeniden açar (deneme sayacı sıfırlanır)",
  "/not <görev no> <metin> — göreve not ekler",
  "/model <haiku|sonnet|opus>[-low|-medium|-high|-xhigh|-max] — üst ajanın modeli ve eforu (ör. opus-high)",
  "/dil <tr|en> — çıktı dili",
  "/temizle — üst ajanın konuşma bağlamını sıfırlar (hafıza notu korunur)",
  "/compact — üst ajan durumu özetleyip hafıza notuna yazar, sonra bağlam temizlenir",
  "/senkronla [liste] — Claude Code'daki becerileri (Figma gibi eklentiler dahil) kütüphaneye ekler; 'liste' yalnızca eklenecekleri gösterir",
  "/<beceri adı> <istek> — kütüphanedeki bir beceriyi üst ajana uygulatır (örn. /awwwards portfolyo sitesi yap). / yazınca beceriler listelenir."
].join("\n");

const fold = (v: string) => v.toLowerCase().replace(/ı/g, "i").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g");

/** Dashboard slash commands: handled here, never sent to a model. `clear` resets the manager's chat context; `toManager` is a message for the manager. */
async function runCommand(text: string, project?: string): Promise<{ text: string; clear?: boolean; toManager?: string; skill?: string }> {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim());
  const cmd = fold(m?.[1] ?? ""), arg = (m?.[2] ?? "").trim();
  const s = await readState();
  const mine = <T>(fn: Parameters<typeof withState<T>>[2]) => withState(HUMAN, "human", fn);
  switch (cmd) {
    case "yardim": case "help": case "?": return { text: COMMAND_HELP };
    case "durum": case "status": {
      const by = (st: string) => s.tasks.filter(t => t.status === st).length;
      const running = s.runs.filter(r => r.kind === "worker" && r.status === "running" && isRunning(r.id));
      const blocked = s.tasks.filter(t => t.status === "blocked").slice(0, 6).map(t => `#${t.id} ${t.title.slice(0, 50)}`);
      return { text: [
        `Durum: ${s.settings.paused ? "DURAKLATILMIŞ" : "çalışıyor"} · üst ajan ${s.settings.manager.model} · paralel ${s.settings.parallel}`,
        `Görevler: yapılacak ${by("todo")}, devam ${by("in_progress")}, inceleme ${by("review")}, engelli ${by("blocked")}, bitti ${by("done")}`,
        `Çalışan işçi: ${running.length}${running.length ? " (" + running.map(r => "#" + r.taskId).join(", ") + ")" : ""}`,
        ...(blocked.length ? ["Engelli: " + blocked.join(" · ")] : [])
      ].join("\n") };
    }
    case "duraklat": case "pause": {
      const now = ["simdi", "now"].includes(fold(arg));
      await mine(st => { st.settings.paused = true; st.settings.pausedAt = new Date().toISOString(); });
      let stopped = 0;
      if (now) for (const r of s.runs) if (r.status === "running" && isRunning(r.id)) { stopRun(r.id); stopped++; }
      return { text: now ? `Duraklatıldı; ${stopped} çalışma durduruldu, görevler yapılacaklara döndü.` : "Duraklatıldı: yeni iş başlamayacak; çalışanlar bitince duracak." };
    }
    case "devam": case "resume": {
      await mine(st => { st.settings.paused = false; delete st.settings.pausedAt; });
      return { text: "Devam edildi: kaldığı yerden sürüyor." };
    }
    case "planla": case "plan": {
      if (!arg) return { text: "Kullanım: /planla <proje>. Projeler: " + (Object.keys(s.projects).join(", ") || "yok") };
      const r = await startPlan(arg);
      return { text: r.ok ? `"${arg}" için plan başlatıldı.` : "Plan başlatılamadı: " + r.error };
    }
    case "triyaj": case "triage": {
      const n = await mine(st => { let c = 0; for (const t of st.tasks) if (t.status === "blocked") { t.triages = 0; delete t.triagedLog; c++; } return c; });
      return { text: n ? `${n} engelli görev üst ajana yeniden inceletilecek (duraklatılmış değilse birkaç saniye içinde).` : "Engelli görev yok." };
    }
    case "yeniden": case "reopen": {
      const id = Number(arg);
      if (!Number.isInteger(id) || !s.tasks.some(t => t.id === id)) return { text: "Kullanım: /yeniden <görev no>" };
      abandonTaskRuns(id);
      await mine(st => { const t = st.tasks.find(x => x.id === id)!; t.status = "todo"; t.assignee = null; t.attemptsSince = st.nextRunId; t.updatedAt = new Date().toISOString(); t.log.push({ by: HUMAN, at: new Date().toISOString(), note: "Komutla yeniden açıldı." }); });
      return { text: `#${id} yeniden açıldı.` };
    }
    case "not": case "note": {
      const nm = /^(\d+)\s+([\s\S]+)$/.exec(arg);
      if (!nm || !s.tasks.some(t => t.id === Number(nm[1]))) return { text: "Kullanım: /not <görev no> <metin>" };
      const id = Number(nm[1]), note = nm[2]!.slice(0, 2000);
      await mine(st => { const t = st.tasks.find(x => x.id === id)!; t.log.push({ by: HUMAN, at: new Date().toISOString(), note }); t.updatedAt = new Date().toISOString(); });
      return { text: `#${id} görevine not eklendi.` };
    }
    case "model": {
      const a = fold(arg);
      if (!CLAUDE_ALIASES.includes(a)) return { text: "Kullanım: /model <haiku|sonnet|opus>[-low|-medium|-high|-xhigh|-max] (ör. opus-high). Şu an: " + s.settings.manager.model };
      await mine(st => { st.settings.manager.model = a; });
      return { text: `Üst ajan modeli: ${a}` };
    }
    case "dil": case "lang": {
      const a = fold(arg);
      if (a !== "tr" && a !== "en") return { text: "Kullanım: /dil <tr|en>. Şu an: " + s.settings.language };
      await mine(st => { st.settings.language = a as "tr" | "en"; });
      return { text: a === "tr" ? "Çıktı dili: Türkçe" : "Output language: English" };
    }
    case "senkronla": case "sync": case "esitle": {
      const dry = ["liste", "list", "dry"].includes(fold(arg));
      const r = await syncClaudeSkills(HUMAN, { dry });
      const names = r.added.slice(0, 12).join(", ") + (r.added.length > 12 ? ` … (+${r.added.length - 12})` : "");
      return { text: r.added.length
        ? `${dry ? "Eklenecek" : "Eklendi"}: ${r.added.length} beceri${!dry && r.refs ? " ve " + r.refs + " referans dosyası" : ""}. Kütüphanede zaten olan: ${r.present}.\n${names}`
        : `Yeni beceri yok: Claude Code'daki ${r.present} becerinin hepsi kütüphanede.` };
    }
    case "temizle": case "clear":
      return { text: "Üst ajanın konuşma bağlamı sıfırlandı: eski mesajlar ona bir daha gösterilmez. Hafıza notu (varsa) korunur.", clear: true };
    case "compact": case "ozet": case "ozetle": {
      const memKey = project ? `manager/hafiza/${project}` : "manager/hafiza";
      return { text: "Üst ajan durumu ve kararları özetleyip hafıza notuna yazacak; bitince konuşma bağlamı temizlenir.",
        toManager: `[/compact] Şu ana kadarki konuşmamızı, projenin durumunu, aldığımız kararları ve açık işleri özetle. Özeti collab_write_note ile key="${memKey}" (append=false) olarak yaz: kısa, maddeli, en fazla 3000 karakter. Sonra bana tek cümlelik bir yanıt ver.` };
    }
    default: {
      const real = Object.keys(s.skills).find(n => n.toLowerCase() === (m?.[1] ?? "").toLowerCase());
      if (real) return { text: "", skill: real, toManager: text.trim() }; // a library skill: the message goes to the manager
      return { text: `Bilinmeyen komut: /${cmd || "?"}. Komutlar için /yardim yazın; beceriler için / yazınca listelenir.` };
    }
  }
}

/**
 * Panel lifecycle. The server exists for the panel: the page polls /api/state every 1.5 s and sends a goodbye beacon when its window closes.
 * Once the panel has been opened and then left, no new work is started; when the last running job has finished, the process exits and
 * frees its ports (HTTP and preview). A server that was never opened (e.g. the login autostart) keeps running as before.
 */
const VIEWER_STALE_MS = 120_000;     // no poll for 2 min = window is gone (covers minimized windows that are throttled)
const VIEWER_EXIT_GRACE_MS = 10_000; // a reload says goodbye and reconnects within this time
let viewerSeen = false, lastPollAt = 0, goodbyeAt = 0;
function viewerPolled() {
  // Panel just opened (first poll, or first poll after it was closed): pick up skills added in Claude Code since then, so the "/" list is current.
  const opened = !viewerSeen || goodbyeAt > lastPollAt || Date.now() - lastPollAt > VIEWER_STALE_MS;
  if (opened) void autoSyncClaudeSkills(HUMAN);
  viewerSeen = true; lastPollAt = Date.now();
}
/** 0 while a panel is open; otherwise the time it was closed. */
function viewerGoneAt(): number {
  if (!viewerSeen) return 0;
  if (goodbyeAt > lastPollAt) return goodbyeAt;
  if (Date.now() - lastPollAt > VIEWER_STALE_MS) return lastPollAt;
  return 0;
}
function shutdownNow(reason: string) {
  console.error(`Shutting down: ${reason}`);
  sttStop();
  previewServer.close();
  server.close();
  setTimeout(() => process.exit(0), 500);
}
setInterval(() => {
  const goneAt = viewerGoneAt();
  setHoldNewWork(goneAt > 0);
  if (goneAt && Date.now() - goneAt >= VIEWER_EXIT_GRACE_MS && activeRunCount() === 0) shutdownNow("panel closed, no running jobs");
}, 3000).unref();

const server = http.createServer(async (req, res) => {
  try {
    // DNS-rebinding / CSRF guard: only our own origin may talk to us.
    if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) return send(res, 403, "bad host", "text/plain");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

    if (req.method === "GET") {
      if (url.pathname === "/yeni" || url.pathname.startsWith("/yeni/")) { // old preview address: keep bookmarks working (the #fragment survives the redirect)
        res.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
        return void res.end();
      }
      const rel = url.pathname === "/" ? "" : url.pathname.startsWith("/app/") ? url.pathname.slice(1) : null; // React UI (dist/web)
      if (rel !== null) {
        const f = resolveWebFile(WEB_DIR, rel);
        if (!f) return send(res, 404, "not found", "text/plain");
        try {
          const buf = await fs.readFile(f.file);
          res.writeHead(200, { "Content-Type": f.type, "Cache-Control": f.cache, "X-Content-Type-Options": "nosniff" });
          return void res.end(buf);
        } catch { return send(res, 404, path.basename(f.file) === "index.html" ? "Arayüz derlenmemiş: npm run build" : "not found", "text/plain"); }
      }
      if (url.pathname === "/api/stt") { // microphone: is local Whisper available? (?warm=1 loads the model in the background)
        if (url.searchParams.get("warm") === "1") void sttStart();
        return json(res, 200, sttStatus());
      }
      if (url.pathname.startsWith("/assets/")) {
        const file = url.pathname.slice("/assets/".length);
        const type = ASSET_TYPES[path.extname(file)];
        if (!/^[\w-]+\.(svg|png)$/.test(file) || !type) return send(res, 404, "not found", "text/plain");
        try {
          const buf = await fs.readFile(path.join(ASSET_DIR, file));
          res.writeHead(200, { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" });
          return void res.end(buf);
        } catch { return send(res, 404, "not found", "text/plain"); }
      }
      if (url.pathname === "/api/state") {
        if (url.searchParams.has("panel")) viewerPolled(); // only the open panel counts (the launcher's own checks do not)
        const s = await readState();
        const running = s.runs.filter(r => r.status === "running" && isRunning(r.id)).map(r => r.id);
        return json(res, 200, { dir: COLLAB_DIR, me: HUMAN, displayName: DISPLAY_NAME, version: VERSION, buildId: BUILD_ID, cpu: cpuPct, now: Date.now(), running, managerBusy: managerActive(), ...s });
      }
      if (url.pathname === "/api/skill") {
        const name = url.searchParams.get("name") ?? "";
        const s = await readState();
        const k = s.skills[name];
        if (!k) return json(res, 404, { error: "skill not found" });
        return json(res, 200, { ...k, content: await readSkillContent(name, k) });
      }
      if (url.pathname === "/api/bridge") {
        const a = url.searchParams.get("a") ?? "", c = url.searchParams.get("b") ?? "";
        const s = await readState();
        if (!s.teams[a] || !s.teams[c] || a === c) return json(res, 404, { error: "team not found" });
        const v = await readBridge(a, c, 60_000, 20_000);
        return json(res, 200, { ...v, owner: bridgeOwner(s, a, c) });
      }
      if (url.pathname === "/api/changes" || url.pathname === "/api/changes/diff") {
        const s = await readState();
        const src = await resolveSource(s, url.searchParams.get("src") ?? "");
        if ("error" in src) return json(res, 404, { error: src.error });
        if (url.pathname === "/api/changes") {
          const c = await listChanges(src);
          return json(res, 200, { ...c, source: { label: src.label, live: src.live, git: src.git, head: src.head, base: src.base } });
        }
        const d = await fileDiff(src, url.searchParams.get("file") ?? "");
        return "error" in d ? json(res, 404, { error: d.error }) : json(res, 200, d);
      }
      if (url.pathname === "/api/preview") return json(res, 200, { up: previewUp, port: PREVIEW_PORT, url: previewUp ? `http://127.0.0.1:${PREVIEW_PORT}/` : "", src: previewSrc });
      if (url.pathname === "/api/models") {
        const agy = await refreshModels(HUMAN, url.searchParams.get("refresh") === "1");
        return json(res, 200, { agy, all: allQualified(agy), claude: CLAUDE_ALIASES });
      }
      if (url.pathname === "/api/project/files" || url.pathname === "/api/project/roadmap") {
        const s = await readState();
        const p = s.projects[url.searchParams.get("name") ?? ""];
        if (!p) return json(res, 404, { error: "project not found" });
        if (url.pathname === "/api/project/files") {
          const files = await listRequirementFiles(p, inboxDir(p.name));
          return json(res, 200, { files: files.map(f => ({ name: path.basename(f.path), where: f.kind, path: f.path })) });
        }
        const which = url.searchParams.get("which") === "report" ? "REPORT.md" : "ROADMAP.md";
        try {
          const txt = await fs.readFile(await projectFile(p.path, which), "utf8");
          return json(res, 200, { file: which, content: txt.replace(/^\uFEFF/, "").slice(0, 200_000) });
        } catch { return json(res, 404, { error: `${which} henüz yok` }); }
      }
      if (url.pathname === "/api/profile/setup") {
        const name = url.searchParams.get("name") ?? "";
        const s = await readState();
        const p = s.profiles[name];
        if (!p) return json(res, 404, { error: "profile not found" });
        const server = `collab-${p.name}`;
        const mcp = { mcpServers: { [server]: { command: "node", args: [INDEX_JS], env: { AGENT_NAME: p.name, ROLE: "worker", COLLAB_DIR: COLLAB_DIR.replace(/\\/g, "/") } } } };
        const prompt = [
          `Sen "${p.name}" adlı işçi ajansın (model: ${p.model}). Yalnızca "${server}" MCP sunucusunun araçlarını kullan.`,
          `1. collab_get_instructions çağır: talimatların, becerilerin ve proje klasörün orada.`,
          `2. collab_wait_for_work çağır. "Nothing new" dönerse tekrar çağır.`,
          `3. Sana atanan (veya atanmamış) todo görevi collab_update_task claim=true ile üstlen.`,
          `4. Düzenleyeceğin dosyaları collab_lock_file ile kilitle, işi yap, kilitleri bırak.`,
          `5. Bitince collab_update_task status="review" ve note'a neyi değiştirdiğini yaz. Kendin "done" yapamazsın.`,
          `6. Takılırsan collab_send_message to="manager" ile sor, görevi "blocked" yap. Sonra 2. adıma dön.`
        ].join("\n");
        return json(res, 200, { server, mcp, prompt });
      }
    }

    if (req.method === "POST") {
      const origin = req.headers.origin;
      if (origin && !ALLOWED_HOSTS.has(new URL(origin).host)) return send(res, 403, "bad origin", "text/plain");
      if (url.pathname === "/api/viewer/bye") { goodbyeAt = Date.now(); return send(res, 204, "", "text/plain"); } // sent by the page on pagehide (sendBeacon)
      if (url.pathname === "/api/transcribe") { // raw recorded audio from the microphone -> text (local Whisper)
        const ct = String(req.headers["content-type"] ?? "");
        if (!/^audio\/(webm|ogg|wav|mp4)/.test(ct)) return send(res, 415, "audio only", "text/plain");
        const chunks: Buffer[] = []; let size = 0;
        for await (const c of req) { size += (c as Buffer).length; if (size > 25_000_000) return json(res, 413, { error: "kayıt çok uzun" }); chunks.push(c as Buffer); }
        try { return json(res, 200, { text: await transcribe(Buffer.concat(chunks), /^audio\/(\w+)/.exec(ct)![1]!, url.searchParams.get("interim") === "1") }); }
        catch (e) { return json(res, 503, { error: (e as Error).message }); }
      }
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415, "json only", "text/plain");
      const b = await readBody(req, url.pathname === "/api/project/upload" ? Math.ceil(MAX_UPLOAD * 1.4) : 400_000);
      const act = <T>(fn: Parameters<typeof withState<T>>[2]) => withState(HUMAN, "human", fn);

      if (url.pathname === "/api/pause" || url.pathname === "/api/resume") {
        const pausing = url.pathname === "/api/pause", now = b.mode === "now";
        await act(s => {
          s.settings.paused = pausing;
          if (pausing) s.settings.pausedAt = new Date().toISOString(); else delete s.settings.pausedAt;
          addMessage(s, { from: "dispatcher", to: "all",
            text: pausing ? (now ? "Duraklatıldı: çalışan işler durduruldu, yapılacaklara döndü." : "Duraklatıldı: yeni iş başlamayacak; çalışanlar bitince duracak.") : "Devam edildi: kaldığı yerden sürüyor." });
        });
        if (pausing && now) { const s = await readState(); for (const r of s.runs) if (r.status === "running" && isRunning(r.id)) stopRun(r.id); }
        return json(res, 200, { ok: true });
      }

      if (url.pathname === "/api/skills/sync") {
        const r = await syncClaudeSkills(HUMAN, { dry: b.dry === true });
        return json(res, 200, { ok: true, ...r });
      }
      if (url.pathname === "/api/command") {
        const text = str(b.text, 2000);
        if (!text.startsWith("/")) return bad(res, "Komut / ile başlamalı.");
        const project = str(b.project, 60) || undefined;
        if (project && !Object.hasOwn((await readState()).projects, project)) return bad(res, `Bilinmeyen proje: ${project}`);
        const reply = await runCommand(text, project);
        const scope = project ? { project } : {};
        if (reply.skill) { // /<skill-name> ...: the user's own message goes to the manager, which applies the skill
          await act(s => { addMessage(s, { from: HUMAN, to: "manager", text: reply.toManager!, ...scope }); });
          return json(res, 200, { ok: true, skill: reply.skill });
        }
        await act(s => {
          addMessage(s, { from: HUMAN, to: "dispatcher", text, ...scope });
          addMessage(s, { from: "dispatcher", to: "all", text: reply.text, ...scope });
          if (reply.toManager) addMessage(s, { from: HUMAN, to: "manager", text: reply.toManager, ...scope });
          if (reply.clear) setChatFrom(s, project ?? null, s.nextMessageId);
        });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/preview/select") {
        const srcId = str(b.src, 80);
        if (!previewUp) return bad(res, `Önizleme sunucusu çalışmıyor (port ${PREVIEW_PORT} kullanımda olabilir).`);
        const r = await resolveSource(await readState(), srcId);
        if ("error" in r) return bad(res, r.error);
        if (r.head) return bad(res, "Bu çalışmanın klasörü artık yok; önizleme yapılamaz.");
        const info = await previewInfo(r.dir);
        previewDir = info.root; previewSrc = srcId;
        return json(res, 200, { ok: true, url: `http://127.0.0.1:${PREVIEW_PORT}/`, label: r.label, hasIndex: info.hasIndex, ...(info.suggestedUrl ? { suggestedUrl: info.suggestedUrl } : {}) });
      }

      if (url.pathname === "/api/shutdown") {
        json(res, 200, { ok: true });
        setTimeout(() => { stopAll(); sttStop(); process.exit(0); }, 250);
        return;
      }

      if (url.pathname === "/api/message") {
        const text = str(b.text, 8000), to = str(b.to, 64) || "all";
        if (!text) return bad(res, "text required");
        const project = str(b.project, 60) || undefined;
        if (project && !Object.hasOwn((await readState()).projects, project)) return bad(res, `Bilinmeyen proje: ${project}`);
        const id = await act(s => addMessage(s, { from: HUMAN, to, text, ...(project ? { project } : {}) }).id);
        return json(res, 200, { ok: true, id });
      }

      if (url.pathname === "/api/team") {
        const name = str(b.name, 40);
        const s0 = await readState();
        const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean))];
        const skills = list(b.skills), startAfter = list(b.startAfter).filter(n => n !== name), talksTo = list(b.talksTo).filter(n => n !== name);
        const err = checkTeam(s0.teams, s0.skills, { name, startAfter, skills });
        if (err) return bad(res, err);
        const project = str(b.project, 60);
        if (project && !s0.projects[project]) return bad(res, "Bilinmeyen proje: " + project);
        await act(s => {
          const prev = s.teams[name];
          s.teams[name] = { name, skills, startAfter, talksTo, createdAt: prev?.createdAt ?? new Date().toISOString(),
            ...(str(b.description, 300) ? { description: str(b.description, 300) } : {}), ...(project ? { project } : {}),
            ...(str(b.instructions, 4000) ? { instructions: str(b.instructions, 4000) } : {}), ...(b.ownsApi === true ? { ownsApi: true } : {}) };
        });
        for (const peer of talksTo) if ((await readState()).teams[peer]) await ensureBridge(name, peer);
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/team/delete") {
        const name = str(b.name, 40);
        await act(s => {
          delete s.teams[name];
          for (const t of Object.values(s.teams)) { t.startAfter = t.startAfter.filter(n => n !== name); t.talksTo = t.talksTo.filter(n => n !== name); }
          for (const t of s.tasks) if (t.team === name) delete t.team;
        });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/bridge/say") {
        const a = str(b.a, 40), c = str(b.b, 40), text = str(b.text, 1500);
        const s = await readState();
        if (!text || !s.teams[a] || !s.teams[c] || a === c) return bad(res, "Takımlar veya mesaj eksik.");
        await appendChannel(a, c, `${DISPLAY_NAME} (kullanıcı)`, text);
        return json(res, 200, { ok: true });
      }

      if (url.pathname === "/api/task/delete") {
        const id = Number(b.id);
        abandonTaskRuns(id); // stop its worker first, so the run's end does not touch a task that is gone
        const r = await act(s => removeTask(s, id));
        return r ? json(res, 200, { ok: true }) : json(res, 404, { error: "task not found" });
      }
      if (url.pathname === "/api/task") {
        const title = str(b.title, 200);
        if (!title) return bad(res, "title required");
        const assignee = str(b.assignee, 64) || null;
        const project = str(b.project, 60) || undefined;
        const priority = (PRIORITIES as readonly string[]).includes(str(b.priority, 10)) ? (str(b.priority, 10) as (typeof PRIORITIES)[number]) : undefined;
        const lv = Number(b.level);
        const level = Number.isInteger(lv) && lv >= 1 && lv <= 6 ? lv : undefined;
        const model = str(b.model, 90);
        const teamIn = str(b.team, 40);
        if (teamIn && !(await readState()).teams[teamIn]) return bad(res, "Bilinmeyen takım: " + teamIn);
        if (model) { const q = parseQualified(model); if (!q || !validModel(q.engine, q.model, await refreshModels(HUMAN))) return bad(res, "Bilinmeyen model: " + model); }
        const id = await act(s => {
          const now = new Date().toISOString();
          const t = { id: s.nextTaskId++, title, description: str(b.description, 4000), status: "todo" as TaskStatus,
            assignee, createdBy: HUMAN, createdAt: now, updatedAt: now, log: [],
            ...(project ? { project } : {}), ...(priority ? { priority } : {}), ...(level ? { level } : {}), ...(model ? { model } : {}), ...(teamIn ? { team: teamIn } : {}) };
          s.tasks.push(t);
          return t.id;
        });
        return json(res, 200, { ok: true, id });
      }

      const m = /^\/api\/task\/(\d+)$/.exec(url.pathname);
      if (m) {
        const id = Number(m[1]);
        const status = str(b.status, 20) as TaskStatus | "";
        if (status && !(TASK_STATUSES as readonly string[]).includes(status)) return bad(res, "bad status");
        const note = str(b.note, 2000);
        const prio = str(b.priority, 10);
        if (prio && !(PRIORITIES as readonly string[]).includes(prio)) return bad(res, "bad priority");
        const hasLevel = b.level !== undefined, lvN = Number(b.level);
        if (hasLevel && b.level !== "" && b.level !== null && !(Number.isInteger(lvN) && lvN >= 1 && lvN <= 6)) return bad(res, "bad level");
        const hasSkills = Array.isArray(b.skills);
        let skillNames: string[] = [];
        if (hasSkills) {
          skillNames = [...new Set((b.skills as unknown[]).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean))];
          if (skillNames.length > MAX_SKILLS_PER_TASK) return bad(res, `Bir göreve en fazla ${MAX_SKILLS_PER_TASK} beceri atanır.`);
          const known = (await readState()).skills;
          const unknown = skillNames.filter(n => !known[n]);
          if (unknown.length) return bad(res, "Bilinmeyen beceri: " + unknown.join(", "));
        }
        const hasDeps = Array.isArray(b.dependsOn);
        let depIds: number[] = [];
        if (hasDeps) {
          depIds = [...new Set((b.dependsOn as unknown[]).map(Number).filter(n => Number.isInteger(n) && n > 0))];
          const st = await readState();
          const missing = depIds.filter(d => !st.tasks.some(x => x.id === d));
          if (missing.length) return bad(res, "Bilinmeyen görev: #" + missing.join(", #"));
          if (depIds.includes(id)) return bad(res, "Bir görev kendine bağlı olamaz.");
          const cyc = depsCreateCycle(st.tasks, id, depIds);
          if (cyc !== null) return bad(res, "Bu bağımlılık döngü oluşturur (#" + cyc + ").");
        }
        const hasTeam = typeof b.team === "string", teamV = str(b.team, 40);
        if (hasTeam && teamV && !(await readState()).teams[teamV]) return bad(res, "Bilinmeyen takım: " + teamV);
        const hasModel = typeof b.model === "string", modelV = str(b.model, 90);
        if (hasModel && modelV) { const q = parseQualified(modelV); if (!q || !validModel(q.engine, q.model, await refreshModels(HUMAN))) return bad(res, "Bilinmeyen model: " + modelV); }
        if (status && status !== "in_progress") abandonTaskRuns(id); // stop the old worker BEFORE the task becomes todo again, so the dispatcher cannot start a new run that this would then kill
        const r = await act(s => {
          const t = s.tasks.find(x => x.id === id);
          if (!t) return false;
          if (status === "todo" && t.status !== "todo") t.attemptsSince = s.nextRunId; // a human reopened it: fresh attempts
          if (status) t.status = status;
          if (prio) t.priority = prio as (typeof PRIORITIES)[number];
          if (hasLevel) { if (b.level === "" || b.level === null) delete t.level; else t.level = lvN; }
          if (hasModel) { if (modelV) t.model = modelV; else delete t.model; }
          if (hasTeam) { if (teamV) t.team = teamV; else delete t.team; }
          if (hasDeps) { if (depIds.length) t.dependsOn = depIds; else delete t.dependsOn; }
          if (hasSkills) { if (skillNames.length) t.skills = skillNames; else delete t.skills; }
          if (typeof b.assignee === "string") t.assignee = str(b.assignee, 64) || null;
          if (note) t.log.push({ by: HUMAN, at: new Date().toISOString(), note });
          t.updatedAt = new Date().toISOString();
          return true;
        });
        return r ? json(res, 200, { ok: true }) : json(res, 404, { error: "task not found" });
      }

      if (url.pathname === "/api/settings") {
        let sbxAllow: string[] | undefined;
        if (Array.isArray(b.sandboxAllow)) { // extra Antigravity sandbox rules: read_url(host), read_file(path), write_file(path), command(...)
          sbxAllow = [...new Set((b.sandboxAllow as unknown[]).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean))];
          if (sbxAllow.length > 60) return bad(res, "En fazla 60 kural.");
          const badRule = sbxAllow.find(x => x.length > 300 || !/^(read_url|read_file|write_file|command|mcp)\(.+\)$/.test(x));
          if (badRule) return bad(res, "Geçersiz kural: " + badRule.slice(0, 80) + " — biçim: read_url(adres), read_file(yol), write_file(yol), command(komut)");
        }
        const agy = await refreshModels(HUMAN);
        const team = (typeof b.team === "object" && b.team !== null ? b.team : {}) as Record<string, { engine?: unknown; model?: unknown }>;
        const nextTeam: Record<string, { engine: Engine; model: string }> = {};
        for (const l of LEVELS) {
          const slot = team[String(l)];
          if (!slot) continue;
          const engine = slot.engine === "claude" ? "claude" : "agy", model = str(slot.model, 80);
          if (!validModel(engine, model, agy)) return bad(res, `Seviye ${l}: bilinmeyen model "${model}"`);
          nextTeam[String(l)] = { engine, model };
        }
        const mgr = b.manager as { model?: unknown } | undefined;
        const mgrModel = str(mgr?.model, 40);
        if (mgrModel && !CLAUDE_ALIASES.includes(mgrModel)) return bad(res, "Üst ajan modeli: haiku, sonnet veya opus olmalı (isteğe bağlı efor eki: -low, -medium, -high, -xhigh, -max).");
        const par = Number(b.parallel);
        if (b.parallel !== undefined && !(Number.isInteger(par) && par >= 0 && par <= 6)) return bad(res, "Paralel işçi sayısı 0–6 olmalı (0 = duraklat).");
        const lang = b.language === "en" ? "en" : b.language === "tr" ? "tr" : undefined;
        let cmds: string[] | undefined;
        if (Array.isArray(b.managerCommands)) {
          cmds = b.managerCommands.filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean);
          if (cmds.length > 20 || cmds.some(c => !/^[\w.-]{1,20}$/.test(c))) return bad(res, "Komutlar: en fazla 20 adet, yalnızca harf/rakam/. _ - (örn. dotnet, npm).");
        }
        const permRaw = str(b.permission, 10), perm = (permRaw === "edits" || permRaw === "sandbox" || permRaw === "full") ? permRaw : undefined;
        if (permRaw && !perm) return bad(res, "İzin modu: edits, sandbox veya full.");
        await act(s => {
          Object.assign(s.settings.team, nextTeam);
          if (mgrModel) s.settings.manager.model = mgrModel;
          if (b.parallel !== undefined) s.settings.parallel = par;
          for (const k of ["autoReview", "worktrees"] as const) if (typeof b[k] === "boolean") s.settings[k] = b[k] as boolean;
          if (perm) s.settings.permission = perm;
          if (lang) s.settings.language = lang;
          if (typeof b.context7 === "boolean") s.settings.context7 = b.context7;
          if (typeof b.managerFigma === "boolean") { if (b.managerFigma) s.settings.managerFigma = true; else delete s.settings.managerFigma; }
          if (sbxAllow) { if (sbxAllow.length) s.settings.sandboxAllow = sbxAllow; else delete s.settings.sandboxAllow; }
          if (cmds) s.settings.managerCommands = cmds;
        });
        if (typeof b.context7 === "boolean") { // keep the Antigravity CLI's own MCP list in step with the switch
          const r = await ensureAgyContext7(b.context7);
          if (!r.ok) return json(res, 200, { ok: true, warning: "Context7 Claude ajanlarında etkin; Antigravity tarafı: " + r.error });
        }
        return json(res, 200, { ok: true });
      }

      if (url.pathname === "/api/run/stop") return json(res, 200, { ok: stopRun(Number(b.id)) });

      if (url.pathname === "/api/profile") {
        const name = str(b.name, 31), model = str(b.model, 80);
        if (!NAME_RE.test(name)) return bad(res, "Ad: 2-31 karakter, harf/rakam/_/- (boşluksuz).");
        if (RESERVED.has(name.toLowerCase())) return bad(res, `"${name}" ayrılmış bir ad.`);
        if (!model || !MODEL_LABEL_RE.test(model)) return bad(res, "Model adı gerekli (harf, rakam, . _ : / - ve boşluk).");
        const skills = Array.isArray(b.skills) ? b.skills.filter((x): x is string => typeof x === "string").slice(0, 50) : [];
        const project = str(b.project, 60) || undefined;
        const out = await act(s => {
          const prev = s.profiles[name];
          const p: Profile = {
            name, model, mode: "manual", enabled: b.enabled === false ? false : true, skills, useWorktree: false,
            extraInstructions: str(b.extraInstructions, 8000), createdAt: prev?.createdAt ?? new Date().toISOString(),
            ...(project ? { project } : {})
          };
          s.profiles[name] = p;
          return p;
        });
        return json(res, 200, { ok: true, profile: out });
      }
      if (url.pathname === "/api/profile/delete") {
        const name = str(b.name, 31);
        await act(s => { delete s.profiles[name]; });
        return json(res, 200, { ok: true });
      }

      if (url.pathname === "/api/skill") {
        const name = str(b.name, 60), content = typeof b.content === "string" ? b.content.slice(0, 120_000) : "";
        if (!SKILL_NAME_RE.test(name)) return bad(res, "Beceri adı: harf, rakam, boşluk, . _ -");
        if (!content.trim()) return bad(res, "İçerik boş.");
        await saveSkill(HUMAN, { name, content, description: str(b.description, 600) || undefined, source: str(b.source, 60) || undefined, global: b.global === true });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/skill/targets") {
        const name = str(b.name, 60);
        const levels = Array.isArray(b.levels) ? [...new Set((b.levels as unknown[]).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 6))].sort() : undefined;
        const ok = await act(s => {
          const k = s.skills[name];
          if (!k) return false;
          if (typeof b.global === "boolean") k.global = b.global;
          if (typeof b.manager === "boolean") { if (b.manager) k.manager = true; else delete k.manager; }
          if (levels) { if (levels.length) k.levels = levels; else delete k.levels; }
          return true;
        });
        return ok ? json(res, 200, { ok: true }) : json(res, 404, { error: "skill not found" });
      }
      if (url.pathname === "/api/skill/global") {
        const name = str(b.name, 60);
        const ok = await act(s => { const k = s.skills[name]; if (!k) return false; k.global = b.global === true; return true; });
        return ok ? json(res, 200, { ok: true }) : json(res, 404, { error: "skill not found" });
      }
      if (url.pathname === "/api/skill/delete") {
        await deleteSkill(HUMAN, str(b.name, 60));
        return json(res, 200, { ok: true });
      }

      if (url.pathname === "/api/pick-folder") {
        let r: string | null | "busy";
        try { r = await pickFolder(str(b.start, 500)); } catch (e) { return bad(res, (e as Error).message); }
        if (r === "busy") return json(res, 409, { error: "Klasör seçici zaten açık." });
        return json(res, 200, { path: r });
      }
      if (url.pathname === "/api/project") {
        const name = str(b.name, 60), dir = str(b.path, 500);
        if (!PROJECT_RE.test(name)) return bad(res, "Proje adı: harf, rakam, boşluk, . _ -");
        let st;
        try { st = await fs.stat(dir); } catch { return bad(res, "Klasör bulunamadı: " + dir); }
        if (!st.isDirectory()) return bad(res, "Bu bir klasör değil.");
        const git = await isGitRepo(dir);
        const brief = str(b.brief, 8000);
        const fullPath = longPath(path.resolve(dir));
        const lines = await readChatLines(fullPath);
        await act(s => {
          const proj = { ...(s.projects[name] ?? {}), name, path: fullPath, git, ...(brief ? { brief } : {}) };
          s.projects[name] = proj;
          restoreProjectChat(s, proj, lines);
        });
        return json(res, 200, { ok: true, git });
      }
      if (url.pathname === "/api/project/brief") {
        const name = str(b.name, 60);
        const ok = await act(s => {
          const p = s.projects[name];
          if (!p) return false;
          if (typeof b.brief === "string") { const v = str(b.brief, 8000); if (v) p.brief = v; else delete p.brief; }
          if (typeof b.conventions === "string") { const v = str(b.conventions, 4000); if (v) p.conventions = v; else delete p.conventions; }
          return true;
        });
        return ok ? json(res, 200, { ok: true }) : json(res, 404, { error: "project not found" });
      }
      if (url.pathname === "/api/project/interview/start") {
        const name = str(b.name, 60);
        const now = new Date().toISOString();
        const prep = await act(s => {
          const p = s.projects[name];
          if (!p) return { ok: false as const, err: 404 as const, msg: "project not found" };
          if (p.interview?.status === "thinking" || p.interview?.status === "asking") return { ok: false as const, err: 400 as const, msg: "Konuşma zaten sürüyor." };
          const prev = p.interview;
          p.interview = { status: "thinking", turns: [], startedAt: now, updatedAt: now };
          return { ok: true as const, prev };
        });
        if (!prep.ok) return json(res, prep.err, { error: prep.msg });
        const r = await startInterviewTurn(name);
        if (!r.ok) {
          await act(s => {
            const p = s.projects[name];
            if (!p || p.interview?.startedAt !== now || p.interview.runId !== undefined) return;
            if (prep.prev) p.interview = prep.prev; else delete p.interview;
          });
          return bad(res, r.error ?? "Konuşma başlatılamadı.");
        }
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/interview/answer") {
        const name = str(b.name, 60);
        const finish = b.finish === true;
        const prep = await act(s => {
          const p = s.projects[name];
          if (!p) return { ok: false as const, err: 404 as const, msg: "project not found" };
          const iv = p.interview;
          if (!iv || iv.status !== "asking" || !iv.turns.length) return { ok: false as const, err: 400 as const, msg: "Şu an cevap beklenmiyor." };
          const idx = iv.turns.length - 1;
          const last = iv.turns[idx]!;
          const checked = validateAnswers(last.questions, b.answers, finish);
          if (!checked.ok) return { ok: false as const, err: 400 as const, msg: checked.error };
          const prevAnswers = last.answers;
          const prevFinish = iv.finishRequested;
          const prevUpdatedAt = iv.updatedAt;
          last.answers = checked.value;
          if (finish) iv.finishRequested = true;
          iv.status = "thinking";
          iv.updatedAt = new Date().toISOString();
          return { ok: true as const, idx, prevAnswers, prevFinish, prevUpdatedAt };
        });
        if (!prep.ok) return json(res, prep.err, { error: prep.msg });
        const r = await startInterviewTurn(name);
        if (!r.ok) {
          await act(s => {
            const iv = s.projects[name]?.interview;
            if (!iv || iv.turns.length - 1 !== prep.idx || iv.runId !== undefined) return;
            const last = iv.turns[prep.idx]!;
            if (prep.prevAnswers === undefined) delete last.answers; else last.answers = prep.prevAnswers;
            if (prep.prevFinish === undefined) delete iv.finishRequested; else iv.finishRequested = prep.prevFinish;
            iv.status = "asking";
            iv.updatedAt = prep.prevUpdatedAt;
          });
          return bad(res, r.error ?? "Konuşma turu başlatılamadı.");
        }
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/interview/retry") {
        const name = str(b.name, 60);
        const s = await readState();
        const p = s.projects[name];
        if (!p) return json(res, 404, { error: "project not found" });
        const iv = p.interview;
        const stuckThinking = iv?.status === "thinking" && (iv.runId === undefined || !isRunning(iv.runId));
        if (iv?.status !== "error" && !stuckThinking) return bad(res, "Tekrar denenecek bir hata yok.");
        const r = await startInterviewTurn(name);
        return r.ok ? json(res, 200, { ok: true }) : bad(res, r.error ?? "Tekrar deneme başlatılamadı.");
      }
      if (url.pathname === "/api/project/interview/apply") {
        const name = str(b.name, 60);
        const s0 = await readState();
        const proj = s0.projects[name];
        if (!proj) return json(res, 404, { error: "project not found" });
        if (proj.interview?.status !== "draft") return bad(res, "Uygulanacak bir taslak yok.");
        if (typeof b.draft !== "object" || b.draft === null || Array.isArray(b.draft)) return bad(res, "Taslak eksik.");
        const d = b.draft as Record<string, unknown>;
        const draft: InterviewDraft = {
          brief: str(d.brief, 8000),
          conventions: str(d.conventions, 4000),
          requirements: str(d.requirements, 60_000),
          agents: str(d.agents, 60_000)
        };
        const rawTeams = b.teams !== undefined ? b.teams : d.teams;
        let teams: DraftTeam[] = [];
        if (rawTeams !== undefined) {
          const checked = checkDraftTeams(rawTeams, s0.skills);
          if (!checked.ok) return bad(res, checked.error);
          teams = checked.teams;
        }
        const allowed: readonly string[] = INTERVIEW_FILES;
        const overwrite = Array.isArray(b.overwrite)
          ? [...new Set((b.overwrite as unknown[]).filter((x): x is string => typeof x === "string" && allowed.includes(x)))]
          : [];
        const overwriteTeams = Array.isArray(b.overwriteTeams)
          ? [...new Set((b.overwriteTeams as unknown[]).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean))]
          : [];
        const fc = await checkInterviewFiles(proj.path, overwrite);
        if (!fc.ok && "missing" in fc) return bad(res, `Proje klasörü bulunamadı: ${proj.path}`);
        const exists = !fc.ok ? fc.exists : [];
        const existsTeams = conflictingTeams(s0.teams, teams, overwriteTeams);
        if (exists.length || existsTeams.length) {
          return json(res, 409, { error: `Şu dosyalar/takımlar zaten var: ${[...exists, ...existsTeams].join(", ")}`, exists, existsTeams });
        }
        const wr = await writeInterviewFiles(proj.path, draft, overwrite);
        if (!wr.ok) {
          if ("missing" in wr) return bad(res, `Proje klasörü bulunamadı: ${proj.path}`);
          return json(res, 409, { error: `Şu dosyalar/takımlar zaten var: ${wr.exists.join(", ")}`, exists: wr.exists, existsTeams: [] });
        }
        const wrote = await act(s => {
          const p = s.projects[name];
          if (!p) return false;
          if (draft.brief) p.brief = draft.brief; else delete p.brief;
          if (draft.conventions) p.conventions = draft.conventions; else delete p.conventions;
          const now = new Date().toISOString();
          for (const t of teams) {
            const prev = s.teams[t.name];
            s.teams[t.name] = {
              name: t.name,
              ...(t.description ? { description: t.description } : {}),
              ...(t.instructions ? { instructions: t.instructions } : {}),
              project: name,
              skills: t.skills.map(k => k.name),
              startAfter: t.startAfter,
              talksTo: t.talksTo,
              ...(t.ownsApi ? { ownsApi: true } : {}),
              createdAt: prev?.createdAt ?? now
            };
          }
          delete p.interview;
          return true;
        });
        if (!wrote) return json(res, 404, { error: "project not found" });
        const bridged = new Set<string>();
        for (const t of teams) {
          for (const peer of t.talksTo) {
            const key = [t.name, peer].sort().join("\0");
            if (bridged.has(key)) continue;
            bridged.add(key);
            try {
              await ensureBridge(t.name, peer);
            } catch (e) {
              console.error(`ensureBridge(${t.name}, ${peer}): ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        }
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/interview/cancel") {
        const name = str(b.name, 60);
        const canceled = await act(s => {
          const p = s.projects[name];
          if (!p) return null;
          const runId = p.interview?.runId;
          delete p.interview;
          return { runId };
        });
        if (!canceled) return json(res, 404, { error: "project not found" });
        if (canceled.runId !== undefined) stopRun(canceled.runId);
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/delete") {
        const name = str(b.name, 60);
        await act(s => { delete s.projects[name]; for (const p of Object.values(s.profiles)) if (p.project === name) delete p.project; });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/upload") {
        const name = str(b.name, 60), filename = path.basename(str(b.filename, 160));
        if (!FILE_RE.test(filename)) return bad(res, "Desteklenen dosyalar: .md .txt .pdf .json .yaml .csv (ad: harf, rakam, boşluk, . _ - ( ))");
        const s = await readState();
        if (!s.projects[name]) return json(res, 404, { error: "project not found" });
        const data = typeof b.data === "string" ? Buffer.from(b.data, "base64") : Buffer.alloc(0);
        if (!data.length) return bad(res, "Dosya boş.");
        if (data.length > MAX_UPLOAD) return bad(res, "Dosya 25 MB'dan büyük.");
        const dir = inboxDir(name);
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, filename), data);
        return json(res, 200, { ok: true, bytes: data.length });
      }
      if (url.pathname === "/api/project/file/delete") {
        const name = str(b.name, 60), filename = path.basename(str(b.filename, 160));
        const s = await readState();
        if (!s.projects[name] || !FILE_RE.test(filename)) return bad(res, "bad request");
        await fs.rm(path.join(inboxDir(name), filename), { force: true });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api/project/plan") {
        const r = await startPlan(str(b.name, 60));
        return r.ok ? json(res, 200, { ok: true }) : bad(res, r.error ?? "Plan başlatılamadı.");
      }
    }
    send(res, 404, NOT_FOUND_PAGE, "text/html; charset=utf-8");
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
});

async function restoreAllProjectChats(): Promise<void> {
  const s0 = await readState();
  const entries = await Promise.all(
    Object.values(s0.projects)
      .filter(p => !s0.messages.some(m => m.project === p.name))
      .map(async p => ({ name: p.name, lines: await readChatLines(p.path) }))
  );
  const nonEmpty = entries.filter(e => e.lines.length > 0);
  if (!nonEmpty.length) return;
  await withState("dispatcher", "system", s => {
    for (const { name, lines } of nonEmpty) {
      const p = s.projects[name];
      if (p) restoreProjectChat(s, p, lines);
    }
  });
}

server.listen(PORT, "127.0.0.1", () => {
  console.error(`Dashboard: http://127.0.0.1:${PORT}  (state dir: ${COLLAB_DIR})`);
  void restoreAllProjectChats().catch(() => undefined);
  startDispatcher(m => console.error(m));
});
server.on("error", e => { console.error("Dashboard server error:", (e as Error).message); process.exit(1); });
