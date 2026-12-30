import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, text, trimText, type Env } from "../body.js";
import { BUILD_ID, DISPLAY_NAME, HUMAN, VERSION, act, cpuPct, viewer } from "../runtime.js";
import { COLLAB_DIR, LEVELS, type Engine, type MemorySettings } from "../../store.js";
import { MEMORY_LIMITS, memorySettings } from "../../memory-config.js";
import { skipRaw } from "../../memory.js";
import { abandonTaskRuns, isRunning, managerActive, managerSetupError, startPlan, stopAll, stopRun } from "../../dispatcher.js";
import { CLAUDE_ALIASES, allQualified, knownModels, parseQualified, validModel } from "../../models.js";
import { BUDGET_MAX_TOKENS, BUDGET_MAX_USD, budgetStates, parseBudget } from "../../budget.js";
import { CLEANUP_DAYS_MAX } from "../../cleanup.js";
import { WORKER_COMMANDS_MAX, parseWorkerCommands } from "../../commands.js";
import { getEngine } from "../../engines/index.js";
import { pickFolder } from "../../folderpick.js";
import { sttStart, sttStatus, sttStop, transcribe } from "../../stt.js";
import { ensureAgyContext7 } from "../../context7.js";
import { syncClaudeSkills } from "../../skillsync.js";
import { addMessage, memoryKey, setChatFrom } from "../../chat.js";
import { agentProfile } from "../../profiles.js";
import { read } from "../../db/tx.js";
import { activeProjects, isArchived, onHold } from "../../projects.js";
import { runProgress } from "../../dispatch/progress.js";
import { t } from "../../i18n/index.js";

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
  uiLanguage: f.any(),
  managerCommands: f.any(),
  workerCommands: f.any(),
  cleanupDays: f.any(),
  budget: f.any(),
  permission: f.text(10),
  autoReview: f.bool(),
  worktrees: f.bool(),
  context7: f.bool(),
  managerFigma: f.bool(),
  usageLimits: f.any(),
  memory: f.any()
});

const RunStopBody = z.object({
  id: f.any()
});

const PickFolderBody = z.object({
  start: f.text(500)
});

/** Why `engine` / `model` cannot run the manager, or null when it can. */
async function managerChoiceError(engine: string, model: string): Promise<string | null> {
  const e = getEngine(engine);
  if (!e) return t("http.unknownEngine");
  if (!e.canManage) return t("http.system.managerCannot", { engine: e.label });
  const known = await e.models().catch(() => []);
  return validModel(engine, model, { [engine]: known }) ? null : t("http.system.managerUnknownModel", { model });
}

/** The changed fields of Settings.memory, or why they are not valid. `agent: null` = back to the fixed rules. */
async function parseMemorySettings(raw: unknown, known: Parameters<typeof validModel>[2]): Promise<Partial<MemorySettings> | string> {
  if (typeof raw !== "object" || raw === null) return t("http.memory.range");
  const r = raw as Record<string, unknown>, out: Partial<MemorySettings> = {};
  if (r.enabled !== undefined) out.enabled = r.enabled === true;
  for (const key of ["everyMessages", "idleMinutes", "minIntervalMinutes"] as const) {
    if (r[key] === undefined) continue;
    const n = r[key] === "" ? NaN : Number(r[key]), [min, max] = MEMORY_LIMITS[key];
    if (!Number.isInteger(n) || n < min || n > max) return t("http.memory.range");
    out[key] = n;
  }
  if (r.agent === null) out.agent = undefined;
  else if (r.agent !== undefined) {
    const a = r.agent as { engine?: unknown; model?: unknown }, engine = getEngine(trimText(a.engine, 40)), model = trimText(a.model, 200);
    if (!engine) return t("http.unknownEngine");
    if (!engine.canManage) return t("http.memory.engineCannot", { engine: engine.label });
    if (!validModel(engine.id, model, known)) return t("http.memory.unknownModel", { model });
    out.agent = { engine: engine.id, model };
  }
  return out;
}

/** Why a request may not name this project, or null (no project, or an active one). */
async function projectError(name: string | undefined): Promise<string | null> {
  if (!name) return null;
  const p = await read(st => st.projects.get(name));
  if (!p) return t("http.unknownProject", { name });
  return p.archivedAt ? t("http.projectArchived", { name }) : null;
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
    projects: st.projects.all(),
    skills: Object.keys(st.skills.all())
  }));
  switch (cmd) {
    case "yardim": case "help": case "?": return { text: t("chat.commands.help") };
    case "durum": case "status": {
      const tasks = s.tasks.filter(t => !isArchived(s.projects, t.project));
      const by = (st: string) => tasks.filter(t => t.status === st).length;
      const running = s.runs.filter(r => r.kind === "worker" && isRunning(r.id));
      const blocked = tasks.filter(t => t.status === "blocked").slice(0, 6).map(t => `#${t.id} ${t.title.slice(0, 50)}`);
      return { text: [
        t("chat.commands.status.line", {
          state: s.settings.paused ? t("chat.commands.status.paused") : t("chat.commands.status.running"),
          engine: engineLabel(s.settings.manager.engine), model: s.settings.manager.model, parallel: s.settings.parallel
        }),
        t("chat.commands.status.tasks", { todo: by("todo"), inProgress: by("in_progress"), review: by("review"), blocked: by("blocked"), done: by("done") }),
        t("chat.commands.status.workers", { count: running.length, ids: running.length ? " (" + running.map(r => "#" + r.taskId).join(", ") + ")" : "" }),
        ...(blocked.length ? [t("chat.commands.status.blocked", { list: blocked.join(" · ") })] : [])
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
      return { text: now ? t("chat.commands.pausedNow", { count: stopped }) : t("chat.paused") };
    }
    case "devam": case "resume": {
      await act(st => {
        const settings = st.settings.get();
        settings.paused = false;
        delete settings.pausedAt;
        st.settings.set(settings);
      });
      return { text: t("chat.resumed") };
    }
    case "planla": case "plan": {
      if (!arg) return { text: t("chat.commands.planUsage", { projects: Object.keys(activeProjects(s.projects)).join(", ") || t("chat.commands.none") }) };
      const r = await startPlan(arg);
      return { text: r.ok ? t("chat.commands.planStarted", { name: arg }) : t("chat.commands.planFailed", { error: String(r.error) }) };
    }
    case "triyaj": case "triage": {
      const n = await act(st => {
        const projects = st.projects.all();
        const blocked = st.tasks.list({ status: "blocked" }).filter(t => !onHold(projects, t.project)); // the triage passes held tasks over
        for (const t of blocked) st.tasks.update(t.id, { triages: 0, triagedLog: undefined });
        return blocked.length;
      });
      return { text: n ? t("chat.commands.triaged", { count: n }) : t("chat.commands.noBlocked") };
    }
    case "yeniden": case "reopen": {
      const id = Number(arg);
      if (!Number.isInteger(id) || !s.tasks.some(t => t.id === id)) return { text: t("chat.commands.reopenUsage") };
      abandonTaskRuns(id);
      await act(st => {
        const now = new Date().toISOString();
        st.tasks.update(id, { status: "todo", assignee: null, attemptsSince: st.runs.nextId(), updatedAt: now });
        st.tasks.addLog(id, { by: HUMAN, at: now, note: t("chat.commands.reopenedNote") });
      });
      return { text: t("chat.commands.reopened", { id }) };
    }
    case "not": case "note": {
      const nm = /^(\d+)\s+([\s\S]+)$/.exec(arg);
      if (!nm || !s.tasks.some(t => t.id === Number(nm[1]))) return { text: t("chat.commands.noteUsage") };
      const id = Number(nm[1]), note = nm[2]!.slice(0, 2000);
      await act(st => {
        const now = new Date().toISOString();
        st.tasks.addLog(id, { by: HUMAN, at: now, note });
        st.tasks.update(id, { updatedAt: now });
      });
      return { text: t("chat.commands.noteAdded", { id }) };
    }
    case "model": {
      const a = fold(arg), cur = s.settings.manager;
      const next = a.includes(":") ? parseQualified(a) : { engine: cur.engine, model: a };
      if (!next || await managerChoiceError(next.engine, next.model)) return { text: t("chat.commands.modelUsage", { current: `${cur.engine}:${cur.model}` }) };
      await act(st => {
        const settings = st.settings.get();
        settings.manager = next;
        st.settings.set(settings);
      });
      const setupWarn = await managerSetupError(next.engine).catch(() => null);
      return { text: t("chat.commands.modelSet", { engine: engineLabel(next.engine), model: next.model }) + (setupWarn ? `\n${setupWarn}` : "") };
    }
    case "dil": case "lang": {
      const a = fold(arg);
      if (a !== "tr" && a !== "en") return { text: t("chat.commands.langUsage", { current: s.settings.language }) };
      await act(st => {
        const settings = st.settings.get();
        settings.language = a as "tr" | "en";
        st.settings.set(settings);
      });
      return { text: a === "tr" ? t("chat.commands.langTr") : "Output language: English" /* deliberately English: confirms the switch in the chosen language */ };
    }
    case "senkronla": case "sync": case "esitle": {
      const dry = ["liste", "list", "dry"].includes(fold(arg));
      const r = await syncClaudeSkills(HUMAN, { dry });
      const names = r.added.slice(0, 12).join(", ") + (r.added.length > 12 ? ` … (+${r.added.length - 12})` : "");
      return { text: r.added.length
        ? (dry
          ? t("chat.commands.syncWouldAdd", { count: r.added.length, present: r.present, names })
          : t("chat.commands.syncAdded", { count: r.added.length, refs: r.refs ? t("chat.commands.syncRefs", { count: r.refs }) : "", present: r.present, names }))
        : t("chat.commands.syncNone", { count: r.present }) };
    }
    case "temizle": case "clear":
      return { text: t("chat.commands.cleared"), clear: true };
    case "compact": case "ozet": case "ozetle": {
      const memKey = memoryKey(project ?? null);
      return { text: t("chat.commands.compacting"),
        toManager: `[/compact] Şu ana kadarki konuşmamızı, projenin durumunu, aldığımız kararları ve açık işleri özetle. Özeti collab_write_note ile key="${memKey}" (append=false) olarak yaz: kısa, maddeli, en fazla 3000 karakter. Sonra bana tek cümlelik bir yanıt ver.` };
    }
    default: {
      const real = s.skills.find(n => n.toLowerCase() === (m?.[1] ?? "").toLowerCase());
      if (real) return { text: "", skill: real, toManager: cmdText.trim() }; // a library skill: the message goes to the manager
      return { text: t("chat.commands.unknown", { cmd: cmd || "?" }) };
    }
  }
}

export const systemRoutes = new Hono<Env>();

systemRoutes.get("/api/state", async c => {
  if (c.req.query("panel") !== undefined) viewer.polled(); // only the open panel counts (the launcher's own checks do not)
  const { s, budgets } = await read(st => ({ s: st.snapshot(), budgets: budgetStates(st) }));
  const live = runProgress(c.req.query("panel") !== undefined);
  const running = s.runs.filter(r => r.status === "running" && isRunning(r.id)).map(r => r.id);
  return json(c, 200, { dir: COLLAB_DIR, me: HUMAN, displayName: DISPLAY_NAME, version: VERSION, buildId: BUILD_ID, cpu: cpuPct(), now: Date.now(), running, live, budgets, managerBusy: managerActive(), ...s });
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
  if (Number.isFinite(cl) && cl > 25_000_000) return json(c, 413, { error: t("http.system.recordingTooLong") });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of c.env.incoming.iterator({ destroyOnReturn: false })) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 25_000_000) return json(c, 413, { error: t("http.system.recordingTooLong") });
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
      text: now ? t("chat.pausedNow") : t("chat.paused")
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
    addMessage(st, { from: "dispatcher", to: "all", text: t("chat.resumed") });
  });
  return json(c, 200, { ok: true });
});

systemRoutes.post("/api/command", async c => {
  const b = await readJson(c, CommandBody);
  if (!b.text.startsWith("/")) return bad(c, t("http.system.commandSlash"));
  const project = b.project || undefined;
  const refused = await projectError(project);
  if (refused) return bad(c, refused);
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
  const refused = await projectError(project);
  if (refused) return bad(c, refused);
  const id = await act(st => addMessage(st, { from: HUMAN, to, text: b.text, ...(project ? { project } : {}) }).id);
  return json(c, 200, { ok: true, id });
});

systemRoutes.post("/api/settings", async c => {
  const b = await readJson(c, SettingsBody);
  const sbxAllow = b.sandboxAllow;
  if (sbxAllow) { // extra Antigravity sandbox rules: read_url(host), read_file(path), write_file(path), command(...)
    if (sbxAllow.length > 60) return bad(c, t("http.system.maxRules"));
    const badRule = sbxAllow.find(x => x.length > 300 || !/^(read_url|read_file|write_file|command|mcp)\(.+\)$/.test(x));
    if (badRule) return bad(c, t("http.system.badRule", { rule: badRule.slice(0, 80) }));
  }
  const team = (typeof b.team === "object" && b.team !== null ? b.team : {}) as Record<string, { engine?: unknown; model?: unknown; profile?: unknown }>;
  const fb = (typeof b.fallback === "object" && b.fallback !== null ? b.fallback : {}) as Record<string, { engine?: unknown; model?: unknown } | null>;
  const known = LEVELS.some(l => team[String(l)] || fb[String(l)]) || (b.memory as { agent?: unknown } | undefined)?.agent ? await knownModels() : {};
  const nextTeam: Record<string, { engine: Engine; model: string }> = {};
  const nextProfiles: Record<string, string> = {}; // { "3": { profile: "x" } }: the level keeps its model for when the profile is taken off again
  for (const l of LEVELS) {
    const slot = team[String(l)];
    if (!slot) continue;
    if (slot.profile) { nextProfiles[String(l)] = trimText(slot.profile, 40); continue; }
    const engine = typeof slot.engine === "string" && getEngine(slot.engine) ? slot.engine : null;
    if (!engine) return bad(c, t("http.unknownEngine"));
    const model = trimText(slot.model, 200);
    if (!validModel(engine, model, known)) return bad(c, t("http.system.levelUnknownModel", { level: l, model }));
    nextTeam[String(l)] = { engine, model };
  }
  const nextFallback: Record<string, { engine: Engine; model: string } | null> = {};
  for (const l of LEVELS) { // null (or engine "") turns the level's fallback off
    if (!Object.hasOwn(fb, String(l))) continue;
    const slot = fb[String(l)];
    if (!slot || slot.engine === "" || slot.engine === null) { nextFallback[String(l)] = null; continue; }
    const engine = typeof slot.engine === "string" && getEngine(slot.engine) ? slot.engine : null;
    if (!engine) return bad(c, t("http.system.fallbackUnknownEngine", { level: l }));
    const model = trimText(slot.model, 200);
    if (!validModel(engine, model, known)) return bad(c, t("http.system.fallbackUnknownModel", { level: l, model }));
    nextFallback[String(l)] = { engine, model };
  }
  if (Object.keys(nextProfiles).length) {
    const settings = await read(st => st.settings.get());
    const unknown = Object.values(nextProfiles).find(n => !agentProfile(settings, n));
    if (unknown !== undefined) return bad(c, t("http.profiles.unknown", { name: unknown }));
  }
  const mgr = b.manager as { engine?: unknown; model?: unknown } | undefined;
  const mgrEngine = trimText(mgr?.engine, 40), mgrModel = trimText(mgr?.model, 200);
  let nextManager: { engine: Engine; model: string } | undefined;
  if (mgrEngine || mgrModel) { // a missing engine keeps the current one; a missing model too, unless the engine changes
    const cur = await read(st => st.settings.get().manager);
    if (mgrEngine && mgrEngine !== cur.engine && !mgrModel) return bad(c, t("http.system.managerModelRequired"));
    nextManager = { engine: mgrEngine || cur.engine, model: mgrModel || cur.model };
    const err = await managerChoiceError(nextManager.engine, nextManager.model);
    if (err) return bad(c, err);
  }
  const par = Number(b.parallel);
  if (b.parallel !== undefined && !(Number.isInteger(par) && par >= 0 && par <= 6)) return bad(c, t("http.system.parallelRange"));
  const lang = b.language === "en" ? "en" : b.language === "tr" ? "tr" : undefined;
  const uiLang = b.uiLanguage === "en" ? "en" : b.uiLanguage === "tr" ? "tr" : undefined;
  let cmds: string[] | undefined;
  if (Array.isArray(b.managerCommands)) {
    cmds = (b.managerCommands as unknown[]).filter((x): x is string => typeof x === "string").map(x => x.trim()).filter(Boolean);
    if (cmds.length > 20 || cmds.some(x => !/^[\w.-]{1,20}$/.test(x))) return bad(c, t("http.system.commandsRule"));
  }
  let workerCmds: string[] | undefined;
  if (b.workerCommands !== undefined) {
    const r = parseWorkerCommands(b.workerCommands);
    if (!Array.isArray(r)) return bad(c, t(`http.system.workerCommands.${r.problem}`, { command: r.command, max: WORKER_COMMANDS_MAX }));
    workerCmds = r;
  }
  const days = b.cleanupDays === undefined ? undefined : Number(b.cleanupDays);
  if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > CLEANUP_DAYS_MAX)) return bad(c, t("http.system.cleanupDays", { max: CLEANUP_DAYS_MAX }));
  const budget = b.budget === undefined ? undefined : parseBudget(b.budget);
  if (budget === null) return bad(c, t("http.system.budgetInvalid", { usd: BUDGET_MAX_USD, tokens: BUDGET_MAX_TOKENS }));
  const permRaw = b.permission, perm = (permRaw === "edits" || permRaw === "sandbox" || permRaw === "full") ? permRaw : undefined;
  if (permRaw && !perm) return bad(c, t("http.system.permissionMode"));
  let limits: Record<string, number> | undefined;
  if (b.usageLimits !== undefined) { // { engineId: runs per day }, 0 or null removes the cap
    if (typeof b.usageLimits !== "object" || b.usageLimits === null || Array.isArray(b.usageLimits)) return bad(c, t("http.system.limitsInvalid"));
    limits = {};
    for (const [id, v] of Object.entries(b.usageLimits as Record<string, unknown>)) {
      if (!getEngine(id)) return bad(c, t("http.unknownEngine"));
      const n = v === null || v === "" ? 0 : Number(v);
      if (!(Number.isInteger(n) && n >= 0 && n <= 10000)) return bad(c, t("http.system.limitRange"));
      limits[id] = n;
    }
  }
  const memory = b.memory === undefined ? undefined : await parseMemorySettings(b.memory, known);
  if (typeof memory === "string") return bad(c, memory);
  await act(st => {
    const settings = st.settings.get();
    if (memory) {
      if (memory.enabled && !memorySettings(settings).enabled) skipRaw(st);
      const next = { ...memorySettings(settings), ...memory };
      if (!next.agent) delete next.agent;
      settings.memory = next;
    }
    Object.assign(settings.team, nextTeam);
    for (const [l, profile] of Object.entries(nextProfiles)) {
      const p = agentProfile(settings, profile);
      if (p) settings.team[l] = { ...(settings.team[l] ?? { engine: p.engine, model: p.model }), profile };
    }
    if (Object.keys(nextFallback).length) settings.fallback = { ...(settings.fallback ?? {}), ...nextFallback };
    if (nextManager) settings.manager = nextManager;
    if (b.parallel !== undefined) settings.parallel = par;
    if (b.autoReview !== undefined) settings.autoReview = b.autoReview;
    if (b.worktrees !== undefined) settings.worktrees = b.worktrees;
    if (perm) settings.permission = perm;
    if (lang) settings.language = lang;
    if (uiLang) settings.uiLanguage = uiLang;
    if (b.context7 !== undefined) settings.context7 = b.context7;
    if (b.managerFigma !== undefined) { if (b.managerFigma) settings.managerFigma = true; else delete settings.managerFigma; }
    if (sbxAllow) { if (sbxAllow.length) settings.sandboxAllow = sbxAllow; else delete settings.sandboxAllow; }
    if (cmds) settings.managerCommands = cmds;
    if (budget) { if (budget.usd || budget.tokens) settings.budget = budget; else delete settings.budget; }
    if (days !== undefined) { if (days) settings.cleanupDays = days; else delete settings.cleanupDays; }
    if (workerCmds) { if (workerCmds.length) settings.workerCommands = workerCmds; else delete settings.workerCommands; }
    if (limits) {
      const next = { ...settings.usageLimits };
      for (const [id, n] of Object.entries(limits)) { if (n > 0) next[id] = n; else delete next[id]; }
      if (Object.keys(next).length) settings.usageLimits = next; else delete settings.usageLimits;
    }
    st.settings.set(settings);
  });
  if (b.context7 !== undefined) { // keep the Antigravity CLI's own MCP list in step with the switch
    const r = await ensureAgyContext7(b.context7);
    if (!r.ok) return json(c, 200, { ok: true, warning: t("http.system.context7Warning", { error: String(r.error) }) });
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
  if (r === "busy") return json(c, 409, { error: t("http.system.pickFolderBusy") });
  return json(c, 200, { path: r });
});
