import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, text, trimText, type Env } from "../body.js";
import { BUILD_ID, DISPLAY_NAME, HUMAN, VERSION, act, cpuPct, viewer } from "../runtime.js";
import { COLLAB_DIR, LEVELS, type Engine } from "../../store.js";
import { abandonTaskRuns, isRunning, managerActive, managerSetupError, startPlan, stopAll, stopRun } from "../../dispatcher.js";
import { CLAUDE_ALIASES, allQualified, knownModels, parseQualified, validModel } from "../../models.js";
import { getEngine } from "../../engines/index.js";
import { pickFolder } from "../../folderpick.js";
import { sttStart, sttStatus, sttStop, transcribe } from "../../stt.js";
import { ensureAgyContext7 } from "../../context7.js";
import { syncClaudeSkills } from "../../skillsync.js";
import { addMessage, memoryKey, setChatFrom } from "../../chat.js";
import { read } from "../../db/tx.js";

const PauseBody = z.object({
  mode: f.any()
});

const ResumeBody = z.object({});

const CommandBody = z.object({
  text: f.text(2000),
  project: f.text(60)
});

const ShutdownBody = z.object({});

const MessageBody = z.object({
  text: f.text(8000),
  to: f.text(64),
  project: f.text(60)
});

const SettingsBody = z.object({
  sandboxAllow: f.list(),
  team: f.any(),
  fallback: f.any(),
  manager: f.any(),
  parallel: f.any(),
  language: f.any(),
  managerCommands: f.any(),
  permission: f.text(10),
  autoReview: f.bool(),
  worktrees: f.bool(),
  context7: f.bool(),
  managerFigma: f.bool(),
  usageLimits: f.any()
});

const RunStopBody = z.object({
  id: f.any()
});

const PickFolderBody = z.object({
  start: f.text(500)
});

const COMMAND_HELP = [
  "Komutlar (üst ajana gitmez, panel anında işler):",
  "/durum — panonun özeti",
  "/duraklat [simdi] — yeni iş başlatmayı durdurur; 'simdi' çalışanları da durdurur",
  "/devam — devam ettirir",
  "/planla <proje> — projeyi üst ajana planlatır",
  "/triyaj — engelli görevleri üst ajana yeniden inceletir",
  "/yeniden <görev no> — görevi yeniden açar (deneme sayacı sıfırlanır)",
  "/not <görev no> <metin> — göreve not ekler",
  "/model [<motor>:]<model> — üst ajanın motoru, modeli ve eforu (ör. opus-high, claude:opus); motor yazılmazsa aynı kalır",
  "/dil <tr|en> — çıktı dili",
  "/temizle — üst ajanın konuşma bağlamını sıfırlar (hafıza notu korunur)",
  "/compact — üst ajan durumu özetleyip hafıza notuna yazar, sonra bağlam temizlenir",
  "/senkronla [liste] — Claude Code'daki becerileri (Figma gibi eklentiler dahil) kütüphaneye ekler; 'liste' yalnızca eklenecekleri gösterir",
  "/<beceri adı> <istek> — kütüphanedeki bir beceriyi üst ajana uygulatır (örn. /awwwards portfolyo sitesi yap). / yazınca beceriler listelenir."
].join("\n");

/** Why `engine` / `model` cannot run the manager, or null when it can. */
async function managerChoiceError(engine: string, model: string): Promise<string | null> {
  const e = getEngine(engine);
  if (!e) return "Bilinmeyen motor";
  if (!e.canManage) return `${e.label} üst ajan olamaz.`;
  const known = await e.models().catch(() => []);
  return validModel(engine, model, { [engine]: known }) ? null : `Üst ajan: bilinmeyen model "${model}"`;
}

const engineLabel = (id: string) => getEngine(id)?.label ?? id;

const fold = (v: string) => v.toLowerCase().replace(/ı/g, "i").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g");

/** Dashboard slash commands: handled here, never sent to a model. `clear` resets the manager's chat context; `toManager` is a message for the manager. */
async function runCommand(cmdText: string, project?: string): Promise<{ text: string; clear?: boolean; toManager?: string; skill?: string }> {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(cmdText.trim());
  const cmd = fold(m?.[1] ?? ""), arg = (m?.[2] ?? "").trim();
  const s = await read(st => ({
    settings: st.settings.get(),
    tasks: st.tasks.list(),
    runs: st.runs.list({ status: "running" }),
    projects: Object.keys(st.projects.all()),
    skills: Object.keys(st.skills.all())
  }));
  switch (cmd) {
    case "yardim": case "help": case "?": return { text: COMMAND_HELP };
    case "durum": case "status": {
      const by = (st: string) => s.tasks.filter(t => t.status === st).length;
      const running = s.runs.filter(r => r.kind === "worker" && isRunning(r.id));
      const blocked = s.tasks.filter(t => t.status === "blocked").slice(0, 6).map(t => `#${t.id} ${t.title.slice(0, 50)}`);
      return { text: [
        `Durum: ${s.settings.paused ? "DURAKLATILMIŞ" : "çalışıyor"} · üst ajan ${engineLabel(s.settings.manager.engine)} ${s.settings.manager.model} · paralel ${s.settings.parallel}`,
        `Görevler: yapılacak ${by("todo")}, devam ${by("in_progress")}, inceleme ${by("review")}, engelli ${by("blocked")}, bitti ${by("done")}`,
        `Çalışan işçi: ${running.length}${running.length ? " (" + running.map(r => "#" + r.taskId).join(", ") + ")" : ""}`,
        ...(blocked.length ? ["Engelli: " + blocked.join(" · ")] : [])
      ].join("\n") };
    }
    case "duraklat": case "pause": {
      const now = ["simdi", "now"].includes(fold(arg));
      await act(st => {
        const settings = st.settings.get();
        settings.paused = true;
        settings.pausedAt = new Date().toISOString();
        st.settings.set(settings);
      });
      let stopped = 0;
      if (now) {
        const running = await read(st => st.runs.list({ status: "running" }));
        for (const r of running) if (isRunning(r.id)) { stopRun(r.id); stopped++; }
      }
      return { text: now ? `Duraklatıldı; ${stopped} çalışma durduruldu, görevler yapılacaklara döndü.` : "Duraklatıldı: yeni iş başlamayacak; çalışanlar bitince duracak." };
    }
    case "devam": case "resume": {
      await act(st => {
        const settings = st.settings.get();
        settings.paused = false;
        delete settings.pausedAt;
        st.settings.set(settings);
      });
      return { text: "Devam edildi: kaldığı yerden sürüyor." };
    }
    case "planla": case "plan": {
      if (!arg) return { text: "Kullanım: /planla <proje>. Projeler: " + (s.projects.join(", ") || "yok") };
      const r = await startPlan(arg);
      return { text: r.ok ? `"${arg}" için plan başlatıldı.` : "Plan başlatılamadı: " + r.error };
    }
    case "triyaj": case "triage": {
      const n = await act(st => {
        const blocked = st.tasks.list({ status: "blocked" });
        for (const t of blocked) st.tasks.update(t.id, { triages: 0, triagedLog: undefined });
        return blocked.length;
      });
      return { text: n ? `${n} engelli görev üst ajana yeniden inceletilecek (duraklatılmış değilse birkaç saniye içinde).` : "Engelli görev yok." };
    }
    case "yeniden": case "reopen": {
      const id = Number(arg);
      if (!Number.isInteger(id) || !s.tasks.some(t => t.id === id)) return { text: "Kullanım: /yeniden <görev no>" };
      abandonTaskRuns(id);
      await act(st => {
        const now = new Date().toISOString();
        st.tasks.update(id, { status: "todo", assignee: null, attemptsSince: st.runs.nextId(), updatedAt: now });
        st.tasks.addLog(id, { by: HUMAN, at: now, note: "Komutla yeniden açıldı." });
      });
      return { text: `#${id} yeniden açıldı.` };
    }
    case "not": case "note": {
      const nm = /^(\d+)\s+([\s\S]+)$/.exec(arg);
      if (!nm || !s.tasks.some(t => t.id === Number(nm[1]))) return { text: "Kullanım: /not <görev no> <metin>" };
      const id = Number(nm[1]), note = nm[2]!.slice(0, 2000);
      await act(st => {
        const now = new Date().toISOString();
        st.tasks.addLog(id, { by: HUMAN, at: now, note });
        st.tasks.update(id, { updatedAt: now });
      });
      return { text: `#${id} görevine not eklendi.` };
    }
    case "model": {
      const a = fold(arg), cur = s.settings.manager;
      const next = a.includes(":") ? parseQualified(a) : { engine: cur.engine, model: a };
      if (!next || await managerChoiceError(next.engine, next.model)) return { text: `Kullanım: /model [<motor>:]<model> (ör. opus-high, claude:opus). Şu an: ${cur.engine}:${cur.model}` };
      await act(st => {
        const settings = st.settings.get();
        settings.manager = next;
        st.settings.set(settings);
      });
      const setupWarn = await managerSetupError(next.engine).catch(() => null);
      return { text: `Üst ajan: ${engineLabel(next.engine)} ${next.model}${setupWarn ? `\n${setupWarn}` : ""}` };
    }
    case "dil": case "lang": {
      const a = fold(arg);
      if (a !== "tr" && a !== "en") return { text: "Kullanım: /dil <tr|en>. Şu an: " + s.settings.language };
      await act(st => {
        const settings = st.settings.get();
        settings.language = a as "tr" | "en";
        st.settings.set(settings);
      });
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
      const memKey = memoryKey(project ?? null);
      return { text: "Üst ajan durumu ve kararları özetleyip hafıza notuna yazacak; bitince konuşma bağlamı temizlenir.",
        toManager: `[/compact] Şu ana kadarki konuşmamızı, projenin durumunu, aldığımız kararları ve açık işleri özetle. Özeti collab_write_note ile key="${memKey}" (append=false) olarak yaz: kısa, maddeli, en fazla 3000 karakter. Sonra bana tek cümlelik bir yanıt ver.` };
    }
    default: {
      const real = s.skills.find(n => n.toLowerCase() === (m?.[1] ?? "").toLowerCase());
      if (real) return { text: "", skill: real, toManager: cmdText.trim() }; // a library skill: the message goes to the manager
      return { text: `Bilinmeyen komut: /${cmd || "?"}. Komutlar için /yardim yazın; beceriler için / yazınca listelenir.` };
    }
  }
}

export const systemRoutes = new Hono<Env>();

systemRoutes.get("/api/state", async c => {
  if (c.req.query("panel") !== undefined) viewer.polled(); // only the open panel counts (the launcher's own checks do not)
  const s = await read(st => st.snapshot());
  const running = s.runs.filter(r => r.status === "running" && isRunning(r.id)).map(r => r.id);
  return json(c, 200, { dir: COLLAB_DIR, me: HUMAN, displayName: DISPLAY_NAME, version: VERSION, buildId: BUILD_ID, cpu: cpuPct(), now: Date.now(), running, managerBusy: managerActive(), ...s });
});

systemRoutes.get("/api/stt", c => { // microphone: is local Whisper available? (?warm=1 loads the model in the background)
  if (c.req.query("warm") === "1") void sttStart();
  return json(c, 200, sttStatus());
});

systemRoutes.get("/api/models", async c => {
  const known = await knownModels(c.req.query("refresh") === "1");
  return json(c, 200, { agy: known.agy ?? [], all: allQualified(known), claude: CLAUDE_ALIASES });
});

systemRoutes.post("/api/viewer/bye", c => { // sent by the page on pagehide (sendBeacon)
  viewer.bye();
  return text(c, 204, "", "text/plain");
});

systemRoutes.post("/api/transcribe", async c => { // raw recorded audio from the microphone -> text (local Whisper)
  const ct = c.req.header("content-type") ?? "";
  if (!/^audio\/(webm|ogg|wav|mp4)/.test(ct)) return text(c, 415, "audio only");
  const cl = Number(c.req.header("content-length"));
  if (Number.isFinite(cl) && cl > 25_000_000) return json(c, 413, { error: "kayıt çok uzun" });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of c.env.incoming.iterator({ destroyOnReturn: false })) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 25_000_000) return json(c, 413, { error: "kayıt çok uzun" });
    chunks.push(buf);
  }
  try {
    return json(c, 200, { text: await transcribe(Buffer.concat(chunks, size), /^audio\/(\w+)/.exec(ct)![1]!, c.req.query("interim") === "1") });
  } catch (e) {
    return json(c, 503, { error: (e as Error).message });
  }
});

systemRoutes.post("/api/pause", async c => {
  const b = await readJson(c, PauseBody);
  const now = b.mode === "now";
  await act(st => {
    const settings = st.settings.get();
    settings.paused = true;
    settings.pausedAt = new Date().toISOString();
    st.settings.set(settings);
    addMessage(st, {
      from: "dispatcher",
      to: "all",
      text: now ? "Duraklatıldı: çalışan işler durduruldu, yapılacaklara döndü." : "Duraklatıldı: yeni iş başlamayacak; çalışanlar bitince duracak."
    });
  });
  if (now) {
    const running = await read(st => st.runs.list({ status: "running" }));
    for (const r of running) if (isRunning(r.id)) stopRun(r.id);
  }
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/resume", async c => {
  await readJson(c, ResumeBody);
  await act(st => {
    const settings = st.settings.get();
    settings.paused = false;
    delete settings.pausedAt;
    st.settings.set(settings);
    addMessage(st, { from: "dispatcher", to: "all", text: "Devam edildi: kaldığı yerden sürüyor." });
  });
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/command", async c => {
  const b = await readJson(c, CommandBody);
  if (!b.text.startsWith("/")) return bad(c, "Komut / ile başlamalı.");
  const project = b.project || undefined;
  if (project && !(await read(st => !!st.projects.get(project)))) return bad(c, `Bilinmeyen proje: ${project}`);
  const reply = await runCommand(b.text, project);
  const scope = project ? { project } : {};
  if (reply.skill) { // /<skill-name> ...: the user's own message goes to the manager, which applies the skill
    await act(st => { addMessage(st, { from: HUMAN, to: "manager", text: reply.toManager!, ...scope }); });
    return json(c, 200, { ok: true, skill: reply.skill });
  }
  await act(st => {
    addMessage(st, { from: HUMAN, to: "dispatcher", text: b.text, ...scope });
    addMessage(st, { from: "dispatcher", to: "all", text: reply.text, ...scope });
    if (reply.toManager) addMessage(st, { from: HUMAN, to: "manager", text: reply.toManager, ...scope });
    if (reply.clear) setChatFrom(st, project ?? null, st.messages.nextId());
  });
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/shutdown", async c => {
  await readJson(c, ShutdownBody);
  setTimeout(() => { stopAll(); sttStop(); process.exit(0); }, 250);
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/message", async c => {
  const b = await readJson(c, MessageBody);
  const to = b.to || "all";
  if (!b.text) return bad(c, "text required");
  const project = b.project || undefined;
  if (project && !(await read(st => !!st.projects.get(project)))) return bad(c, `Bilinmeyen proje: ${project}`);
  const id = await act(st => addMessage(st, { from: HUMAN, to, text: b.text, ...(project ? { project } : {}) }).id);
  return json(c, 200, { ok: true, id });
});

systemRoutes.post("/api/settings", async c => {
  const b = await readJson(c, SettingsBody);
  const sbxAllow = b.sandboxAllow;
  if (sbxAllow) { // extra Antigravity sandbox rules: read_url(host), read_file(path), write_file(path), command(...)
    if (sbxAllow.length > 60) return bad(c, "En fazla 60 kural.");
    const badRule = sbxAllow.find(x => x.length > 300 || !/^(read_url|read_file|write_file|command|mcp)\(.+\)$/.test(x));
    if (badRule) return bad(c, "Geçersiz kural: " + badRule.slice(0, 80) + " — biçim: read_url(adres), read_file(yol), write_file(yol), command(komut)");
  }
  const team = (typeof b.team === "object" && b.team !== null ? b.team : {}) as Record<string, { engine?: unknown; model?: unknown }>;
  const fb = (typeof b.fallback === "object" && b.fallback !== null ? b.fallback : {}) as Record<string, { engine?: unknown; model?: unknown } | null>;
  const known = LEVELS.some(l => team[String(l)] || fb[String(l)]) ? await knownModels() : {};
  const nextTeam: Record<string, { engine: Engine; model: string }> = {};
  for (const l of LEVELS) {
    const slot = team[String(l)];
    if (!slot) continue;
    const engine = typeof slot.engine === "string" && getEngine(slot.engine) ? slot.engine : null;
    if (!engine) return bad(c, "Bilinmeyen motor");
    const model = trimText(slot.model, 200);
    if (!validModel(engine, model, known)) return bad(c, `Seviye ${l}: bilinmeyen model "${model}"`);
    nextTeam[String(l)] = { engine, model };
  }
  const nextFallback: Record<string, { engine: Engine; model: string } | null> = {};
  for (const l of LEVELS) { // null (or engine "") turns the level's fallback off
    if (!Object.hasOwn(fb, String(l))) continue;
    const slot = fb[String(l)];
    if (!slot || slot.engine === "" || slot.engine === null) { nextFallback[String(l)] = null; continue; }
    const engine = typeof slot.engine === "string" && getEngine(slot.engine) ? slot.engine : null;
    if (!engine) return bad(c, `Seviye ${l} yedeği: bilinmeyen motor`);
    const model = trimText(slot.model, 200);
    if (!validModel(engine, model, known)) return bad(c, `Seviye ${l} yedeği: bilinmeyen model "${model}"`);
    nextFallback[String(l)] = { engine, model };
  }
  const mgr = b.manager as { engine?: unknown; model?: unknown } | undefined;
  const mgrEngine = trimText(mgr?.engine, 40), mgrModel = trimText(mgr?.model, 200);
  let nextManager: { engine: Engine; model: string } | undefined;
  if (mgrEngine || mgrModel) { // a missing engine keeps the current one; a missing model too, unless the engine changes
    const cur = await read(st => st.settings.get().manager);
    if (mgrEngine && mgrEngine !== cur.engine && !mgrModel) return bad(c, "Üst ajan motoru değişirken model de seçilmeli.");
    nextManager = { engine: mgrEngine || cur.engine, model: mgrModel || cur.model };
    const err = await managerChoiceError(nextManager.engine, nextManager.model);
    if (err) return bad(c, err);
  }
  const par = Number(b.parallel);
  if (b.parallel !== undefined && !(Number.isInteger(par) && par >= 0 && par <= 6)) return bad(c, "Paralel işçi sayısı 0–6 olmalı (0 = duraklat).");
  const lang = b.language === "en" ? "en" : b.language === "tr" ? "tr" : undefined;
  let cmds: string[] | undefined;
  if (Array.isArray(b.managerCommands)) {
    cmds = (b.managerCommands as unknown[]).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean);
    if (cmds.length > 20 || cmds.some(x => !/^[\w.-]{1,20}$/.test(x))) return bad(c, "Komutlar: en fazla 20 adet, yalnızca harf/rakam/. _ - (örn. dotnet, npm).");
  }
  const permRaw = b.permission, perm = (permRaw === "edits" || permRaw === "sandbox" || permRaw === "full") ? permRaw : undefined;
  if (permRaw && !perm) return bad(c, "İzin modu: edits, sandbox veya full.");
  let limits: Record<string, number> | undefined;
  if (b.usageLimits !== undefined) { // { engineId: runs per day }, 0 or null removes the cap
    if (typeof b.usageLimits !== "object" || b.usageLimits === null || Array.isArray(b.usageLimits)) return bad(c, "Günlük sınırlar geçersiz.");
    limits = {};
    for (const [id, v] of Object.entries(b.usageLimits as Record<string, unknown>)) {
      if (!getEngine(id)) return bad(c, "Bilinmeyen motor");
      const n = v === null || v === "" ? 0 : Number(v);
      if (!(Number.isInteger(n) && n >= 0 && n <= 10000)) return bad(c, "Günlük sınır 0–10000 arası tam sayı olmalı (0 = sınır yok).");
      limits[id] = n;
    }
  }
  await act(st => {
    const settings = st.settings.get();
    Object.assign(settings.team, nextTeam);
    if (Object.keys(nextFallback).length) settings.fallback = { ...(settings.fallback ?? {}), ...nextFallback };
    if (nextManager) settings.manager = nextManager;
    if (b.parallel !== undefined) settings.parallel = par;
    if (b.autoReview !== undefined) settings.autoReview = b.autoReview;
    if (b.worktrees !== undefined) settings.worktrees = b.worktrees;
    if (perm) settings.permission = perm;
    if (lang) settings.language = lang;
    if (b.context7 !== undefined) settings.context7 = b.context7;
    if (b.managerFigma !== undefined) { if (b.managerFigma) settings.managerFigma = true; else delete settings.managerFigma; }
    if (sbxAllow) { if (sbxAllow.length) settings.sandboxAllow = sbxAllow; else delete settings.sandboxAllow; }
    if (cmds) settings.managerCommands = cmds;
    if (limits) {
      const next = { ...settings.usageLimits };
      for (const [id, n] of Object.entries(limits)) { if (n > 0) next[id] = n; else delete next[id]; }
      if (Object.keys(next).length) settings.usageLimits = next; else delete settings.usageLimits;
    }
    st.settings.set(settings);
  });
  if (b.context7 !== undefined) { // keep the Antigravity CLI's own MCP list in step with the switch
    const r = await ensureAgyContext7(b.context7);
    if (!r.ok) return json(c, 200, { ok: true, warning: "Context7 Claude ajanlarında etkin; Antigravity tarafı: " + r.error });
  }
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/run/stop", async c => {
  const b = await readJson(c, RunStopBody);
  return json(c, 200, { ok: stopRun(Number(b.id)) });
});

systemRoutes.post("/api/pick-folder", async c => {
  const b = await readJson(c, PickFolderBody);
  let r: string | null | "busy";
  try { r = await pickFolder(b.start); } catch (e) { return bad(c, (e as Error).message); }
  if (r === "busy") return json(c, 409, { error: "Klasör seçici zaten açık." });
  return json(c, 200, { path: r });
});
