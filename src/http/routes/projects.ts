import { promises as fs } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import * as z from "zod/v4";
import { f, json, readJson, type Env } from "../body.js";
import { FILE_RE, MAX_UPLOAD, PROJECT_RE, act } from "../runtime.js";
import { longPath, readState, type DraftTeam, type InterviewDraft } from "../../store.js";
import { inboxDir, isRunning, listRequirementFiles, startInterviewTurn, startPlan, stopRun } from "../../dispatcher.js";
import { INTERVIEW_FILES, checkDraftTeams, checkInterviewFiles, conflictingTeams, validateAnswers, writeInterviewFiles } from "../../interview.js";
import { ensureBridge } from "../../teams.js";
import { projectFile, readChatLines, restoreProjectChat } from "../../chat.js";

const ProjectBody = z.object({
  name: f.text(60),
  path: f.text(500),
  brief: f.text(8000)
});

const ProjectBriefBody = z.object({
  name: f.text(60),
  brief: f.any(),
  conventions: f.any()
});

const ProjectDeleteBody = z.object({
  name: f.text(60)
});

const ProjectUploadBody = z.object({
  name: f.text(60),
  filename: f.text(160),
  data: f.any()
});

const ProjectFileDeleteBody = z.object({
  name: f.text(60),
  filename: f.text(160)
});

const ProjectPlanBody = z.object({
  name: f.text(60)
});

const ProjectInterviewStartBody = z.object({
  name: f.text(60)
});

const ProjectInterviewAnswerBody = z.object({
  name: f.text(60),
  finish: f.flag(),
  answers: f.any()
});

const ProjectInterviewRetryBody = z.object({
  name: f.text(60)
});

const InterviewDraftBody = z.object({
  brief: f.text(8000),
  conventions: f.text(4000),
  requirements: f.text(60_000),
  agents: f.text(60_000),
  teams: f.any()
});

const ProjectInterviewApplyBody = z.object({
  name: f.text(60),
  draft: f.any(),
  teams: f.any(),
  overwrite: f.any(),
  overwriteTeams: f.list()
});

const ProjectInterviewCancelBody = z.object({
  name: f.text(60)
});

const bad = (c: Parameters<typeof json>[0], msg: string) => json(c, 400, { error: msg });

async function isGitRepo(dir: string): Promise<boolean> {
  try { await fs.stat(path.join(dir, ".git")); return true; } catch { return false; }
}

export const projectsRoutes = new Hono<Env>();

projectsRoutes.get("/api/project/files", async c => {
  const s = await readState();
  const p = s.projects[c.req.query("name") ?? ""];
  if (!p) return json(c, 404, { error: "project not found" });
  const files = await listRequirementFiles(p, inboxDir(p.name));
  return json(c, 200, { files: files.map(item => ({ name: path.basename(item.path), where: item.kind, path: item.path })) });
});

projectsRoutes.get("/api/project/roadmap", async c => {
  const s = await readState();
  const p = s.projects[c.req.query("name") ?? ""];
  if (!p) return json(c, 404, { error: "project not found" });
  const which = c.req.query("which") === "report" ? "REPORT.md" : "ROADMAP.md";
  try {
    const txt = await fs.readFile(await projectFile(p.path, which), "utf8");
    return json(c, 200, { file: which, content: txt.replace(/^\uFEFF/, "").slice(0, 200_000) });
  } catch { return json(c, 404, { error: `${which} henüz yok` }); }
});

projectsRoutes.post("/api/project", async c => {
  const b = await readJson(c, ProjectBody);
  const name = b.name, dir = b.path;
  if (!PROJECT_RE.test(name)) return bad(c, "Proje adı: harf, rakam, boşluk, . _ -");
  let st;
  try { st = await fs.stat(dir); } catch { return bad(c, "Klasör bulunamadı: " + dir); }
  if (!st.isDirectory()) return bad(c, "Bu bir klasör değil.");
  const git = await isGitRepo(dir);
  const brief = b.brief;
  const fullPath = longPath(path.resolve(dir));
  const lines = await readChatLines(fullPath);
  await act(s => {
    const proj = { ...(s.projects[name] ?? {}), name, path: fullPath, git, ...(brief ? { brief } : {}) };
    s.projects[name] = proj;
    restoreProjectChat(s, proj, lines);
  });
  return json(c, 200, { ok: true, git });
});

projectsRoutes.post("/api/project/brief", async c => {
  const b = await readJson(c, ProjectBriefBody);
  const ok = await act(s => {
    const p = s.projects[b.name];
    if (!p) return false;
    if (typeof b.brief === "string") { const v = b.brief.trim().slice(0, 8000); if (v) p.brief = v; else delete p.brief; }
    if (typeof b.conventions === "string") { const v = b.conventions.trim().slice(0, 4000); if (v) p.conventions = v; else delete p.conventions; }
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "project not found" });
});

projectsRoutes.post("/api/project/interview/start", async c => {
  const { name } = await readJson(c, ProjectInterviewStartBody);
  const now = new Date().toISOString();
  const prep = await act(s => {
    const p = s.projects[name];
    if (!p) return { ok: false as const, err: 404 as const, msg: "project not found" };
    if (p.interview?.status === "thinking" || p.interview?.status === "asking") return { ok: false as const, err: 400 as const, msg: "Konuşma zaten sürüyor." };
    const prev = p.interview;
    p.interview = { status: "thinking", turns: [], startedAt: now, updatedAt: now };
    return { ok: true as const, prev };
  });
  if (!prep.ok) return json(c, prep.err, { error: prep.msg });
  const r = await startInterviewTurn(name);
  if (!r.ok) {
    await act(s => {
      const p = s.projects[name];
      if (!p || p.interview?.startedAt !== now || p.interview.runId !== undefined) return;
      if (prep.prev) p.interview = prep.prev; else delete p.interview;
    });
    return bad(c, r.error ?? "Konuşma başlatılamadı.");
  }
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/interview/answer", async c => {
  const b = await readJson(c, ProjectInterviewAnswerBody);
  const name = b.name;
  const finish = b.finish;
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
  if (!prep.ok) return json(c, prep.err, { error: prep.msg });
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
    return bad(c, r.error ?? "Konuşma turu başlatılamadı.");
  }
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/interview/retry", async c => {
  const { name } = await readJson(c, ProjectInterviewRetryBody);
  const s = await readState();
  const p = s.projects[name];
  if (!p) return json(c, 404, { error: "project not found" });
  const iv = p.interview;
  const stuckThinking = iv?.status === "thinking" && (iv.runId === undefined || !isRunning(iv.runId));
  if (iv?.status !== "error" && !stuckThinking) return bad(c, "Tekrar denenecek bir hata yok.");
  const r = await startInterviewTurn(name);
  return r.ok ? json(c, 200, { ok: true }) : bad(c, r.error ?? "Tekrar deneme başlatılamadı.");
});

projectsRoutes.post("/api/project/interview/apply", async c => {
  const b = await readJson(c, ProjectInterviewApplyBody);
  const name = b.name;
  const s0 = await readState();
  const proj = s0.projects[name];
  if (!proj) return json(c, 404, { error: "project not found" });
  if (proj.interview?.status !== "draft") return bad(c, "Uygulanacak bir taslak yok.");
  if (typeof b.draft !== "object" || b.draft === null || Array.isArray(b.draft)) return bad(c, "Taslak eksik.");
  const d = InterviewDraftBody.parse(b.draft);
  const draft: InterviewDraft = {
    brief: d.brief,
    conventions: d.conventions,
    requirements: d.requirements,
    agents: d.agents
  };
  const rawTeams = b.teams !== undefined ? b.teams : d.teams;
  let teams: DraftTeam[] = [];
  if (rawTeams !== undefined) {
    const checked = checkDraftTeams(rawTeams, s0.skills);
    if (!checked.ok) return bad(c, checked.error);
    teams = checked.teams;
  }
  const allowed: readonly string[] = INTERVIEW_FILES;
  const overwrite = Array.isArray(b.overwrite)
    ? [...new Set((b.overwrite as unknown[]).filter((x): x is string => typeof x === "string" && allowed.includes(x)))]
    : [];
  const overwriteTeams = b.overwriteTeams ?? [];
  const fc = await checkInterviewFiles(proj.path, overwrite);
  if (!fc.ok && "missing" in fc) return bad(c, `Proje klasörü bulunamadı: ${proj.path}`);
  const exists = !fc.ok ? fc.exists : [];
  const existsTeams = conflictingTeams(s0.teams, teams, overwriteTeams);
  if (exists.length || existsTeams.length) {
    return json(c, 409, { error: `Şu dosyalar/takımlar zaten var: ${[...exists, ...existsTeams].join(", ")}`, exists, existsTeams });
  }
  const wr = await writeInterviewFiles(proj.path, draft, overwrite);
  if (!wr.ok) {
    if ("missing" in wr) return bad(c, `Proje klasörü bulunamadı: ${proj.path}`);
    return json(c, 409, { error: `Şu dosyalar/takımlar zaten var: ${wr.exists.join(", ")}`, exists: wr.exists, existsTeams: [] });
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
  if (!wrote) return json(c, 404, { error: "project not found" });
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
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/interview/cancel", async c => {
  const { name } = await readJson(c, ProjectInterviewCancelBody);
  const canceled = await act(s => {
    const p = s.projects[name];
    if (!p) return null;
    const runId = p.interview?.runId;
    delete p.interview;
    return { runId };
  });
  if (!canceled) return json(c, 404, { error: "project not found" });
  if (canceled.runId !== undefined) stopRun(canceled.runId);
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/delete", async c => {
  const { name } = await readJson(c, ProjectDeleteBody);
  await act(s => { delete s.projects[name]; for (const p of Object.values(s.profiles)) if (p.project === name) delete p.project; });
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/upload", async c => {
  const b = await readJson(c, ProjectUploadBody, Math.ceil(MAX_UPLOAD * 1.4));
  const name = b.name, filename = path.basename(b.filename);
  if (!FILE_RE.test(filename)) return bad(c, "Desteklenen dosyalar: .md .txt .pdf .json .yaml .csv (ad: harf, rakam, boşluk, . _ - ( ))");
  const s = await readState();
  if (!s.projects[name]) return json(c, 404, { error: "project not found" });
  const data = typeof b.data === "string" ? Buffer.from(b.data, "base64") : Buffer.alloc(0);
  if (!data.length) return bad(c, "Dosya boş.");
  if (data.length > MAX_UPLOAD) return bad(c, "Dosya 25 MB'dan büyük.");
  const dir = inboxDir(name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, filename), data);
  return json(c, 200, { ok: true, bytes: data.length });
});

projectsRoutes.post("/api/project/file/delete", async c => {
  const b = await readJson(c, ProjectFileDeleteBody);
  const name = b.name, filename = path.basename(b.filename);
  const s = await readState();
  if (!s.projects[name] || !FILE_RE.test(filename)) return bad(c, "bad request");
  await fs.rm(path.join(inboxDir(name), filename), { force: true });
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/plan", async c => {
  const { name } = await readJson(c, ProjectPlanBody);
  const r = await startPlan(name);
  return r.ok ? json(c, 200, { ok: true }) : bad(c, r.error ?? "Plan başlatılamadı.");
});
