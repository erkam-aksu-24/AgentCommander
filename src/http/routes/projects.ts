import { promises as fs } from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, trimText, type Env } from "../body.js";
import { FILE_RE, MAX_UPLOAD, PROJECT_RE, act } from "../runtime.js";
import { longPath, type DraftTeam, type InterviewDraft } from "../../store.js";
import { inboxDir, isRunning, listRequirementFiles, startInterviewTurn, startPlan, stopRun } from "../../dispatcher.js";
import { INTERVIEW_FILES, checkDraftTeams, checkInterviewFiles, conflictingTeams, validateAnswers, writeInterviewFiles } from "../../interview.js";
import { ensureBridge } from "../../teams.js";
import { projectFile, readChatLines, restoreProjectChat } from "../../chat.js";
import { read } from "../../db/tx.js";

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
  name: f.text(60),
  brief: f.any()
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

async function isGitRepo(dir: string): Promise<boolean> {
  try { await fs.stat(path.join(dir, ".git")); return true; } catch { return false; }
}

export const projectsRoutes = new Hono<Env>();

projectsRoutes.get("/api/project/files", async c => {
  const name = c.req.query("name") ?? "";
  const p = await read(st => st.projects.get(name));
  if (!p) return json(c, 404, { error: "project not found" });
  const files = await listRequirementFiles(p, inboxDir(p.name));
  return json(c, 200, { files: files.map(item => ({ name: path.basename(item.path), where: item.kind, path: item.path })) });
});

projectsRoutes.get("/api/project/roadmap", async c => {
  const name = c.req.query("name") ?? "";
  const p = await read(st => st.projects.get(name));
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
  await act(store => {
    const proj = { ...(store.projects.get(name) ?? {}), name, path: fullPath, git, ...(brief ? { brief } : {}) };
    store.projects.put(name, proj);
    restoreProjectChat(store, proj, lines);
  });
  return json(c, 200, { ok: true, git });
});

projectsRoutes.post("/api/project/brief", async c => {
  const b = await readJson(c, ProjectBriefBody);
  const ok = await act(st => {
    const p = st.projects.get(b.name);
    if (!p) return false;
    if (typeof b.brief === "string") { const v = trimText(b.brief, 8000); if (v) p.brief = v; else delete p.brief; }
    if (typeof b.conventions === "string") { const v = trimText(b.conventions, 4000); if (v) p.conventions = v; else delete p.conventions; }
    st.projects.put(b.name, p);
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "project not found" });
});

projectsRoutes.post("/api/project/interview/start", async c => {
  const { name, brief } = await readJson(c, ProjectInterviewStartBody);
  // The user's own idea comes first: a string `brief` replaces the saved one; without any idea the manager is not started.
  const idea = typeof brief === "string" ? trimText(brief, 8000) : undefined;
  const now = new Date().toISOString();
  const prep = await act(st => {
    const p = st.projects.get(name);
    if (!p) return { ok: false as const, err: 404 as const, msg: "project not found" };
    if (p.interview?.status === "thinking" || p.interview?.status === "asking") return { ok: false as const, err: 400 as const, msg: "Konuşma zaten sürüyor." };
    if (!(idea ?? p.brief?.trim())) return { ok: false as const, err: 400 as const, msg: "Önce fikrinizi yazın." };
    if (idea) p.brief = idea;
    const prev = p.interview;
    p.interview = { status: "thinking", turns: [], startedAt: now, updatedAt: now };
    st.projects.put(name, p);
    return { ok: true as const, prev };
  });
  if (!prep.ok) return json(c, prep.err, { error: prep.msg });
  const r = await startInterviewTurn(name);
  if (!r.ok) {
    await act(st => {
      const p = st.projects.get(name);
      if (!p || p.interview?.startedAt !== now || p.interview.runId !== undefined) return;
      if (prep.prev) p.interview = prep.prev; else delete p.interview;
      st.projects.put(name, p);
    });
    return bad(c, r.error ?? "Konuşma başlatılamadı.");
  }
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/interview/answer", async c => {
  const b = await readJson(c, ProjectInterviewAnswerBody);
  const name = b.name;
  const finish = b.finish;
  const prep = await act(st => {
    const p = st.projects.get(name);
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
    st.projects.put(name, p);
    return { ok: true as const, idx, prevAnswers, prevFinish, prevUpdatedAt };
  });
  if (!prep.ok) return json(c, prep.err, { error: prep.msg });
  const r = await startInterviewTurn(name);
  if (!r.ok) {
    await act(st => {
      const p = st.projects.get(name);
      const iv = p?.interview;
      if (!p || !iv || iv.turns.length - 1 !== prep.idx || iv.runId !== undefined) return;
      const last = iv.turns[prep.idx]!;
      if (prep.prevAnswers === undefined) delete last.answers; else last.answers = prep.prevAnswers;
      if (prep.prevFinish === undefined) delete iv.finishRequested; else iv.finishRequested = prep.prevFinish;
      iv.status = "asking";
      iv.updatedAt = prep.prevUpdatedAt;
      st.projects.put(name, p);
    });
    return bad(c, r.error ?? "Konuşma turu başlatılamadı.");
  }
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/interview/retry", async c => {
  const { name } = await readJson(c, ProjectInterviewRetryBody);
  const p = await read(st => st.projects.get(name));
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
  const { proj, skills, existingTeams } = await read(st => ({
    proj: st.projects.get(name),
    skills: st.skills.all(),
    existingTeams: st.teams.all()
  }));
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
    const checked = checkDraftTeams(rawTeams, skills);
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
  const existsTeams = conflictingTeams(existingTeams, teams, overwriteTeams);
  if (exists.length || existsTeams.length) {
    return json(c, 409, { error: `Şu dosyalar/takımlar zaten var: ${[...exists, ...existsTeams].join(", ")}`, exists, existsTeams });
  }
  const wr = await writeInterviewFiles(proj.path, draft, overwrite);
  if (!wr.ok) {
    if ("missing" in wr) return bad(c, `Proje klasörü bulunamadı: ${proj.path}`);
    return json(c, 409, { error: `Şu dosyalar/takımlar zaten var: ${wr.exists.join(", ")}`, exists: wr.exists, existsTeams: [] });
  }
  const wrote = await act(st => {
    const p = st.projects.get(name);
    if (!p) return false;
    if (draft.brief) p.brief = draft.brief; else delete p.brief;
    if (draft.conventions) p.conventions = draft.conventions; else delete p.conventions;
    const now = new Date().toISOString();
    for (const t of teams) {
      const prev = st.teams.get(t.name);
      st.teams.put(t.name, {
        name: t.name,
        ...(t.description ? { description: t.description } : {}),
        ...(t.instructions ? { instructions: t.instructions } : {}),
        project: name,
        skills: t.skills.map(k => k.name),
        startAfter: t.startAfter,
        talksTo: t.talksTo,
        ...(t.ownsApi ? { ownsApi: true } : {}),
        createdAt: prev?.createdAt ?? now
      });
    }
    delete p.interview;
    st.projects.put(name, p);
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
  const canceled = await act(st => {
    const p = st.projects.get(name);
    if (!p) return null;
    const runId = p.interview?.runId;
    delete p.interview;
    st.projects.put(name, p);
    return { runId };
  });
  if (!canceled) return json(c, 404, { error: "project not found" });
  if (canceled.runId !== undefined) stopRun(canceled.runId);
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/delete", async c => {
  const { name } = await readJson(c, ProjectDeleteBody);
  await act(st => {
    st.projects.delete(name);
    for (const [key, p] of Object.entries(st.profiles.all())) {
      if (p.project !== name) continue;
      delete p.project;
      st.profiles.put(key, p);
    }
  });
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/upload", async c => {
  const b = await readJson(c, ProjectUploadBody, Math.ceil(MAX_UPLOAD * 1.4));
  const name = b.name, filename = path.basename(b.filename);
  if (!FILE_RE.test(filename)) return bad(c, "Desteklenen dosyalar: .md .txt .pdf .json .yaml .csv (ad: harf, rakam, boşluk, . _ - ( ))");
  const exists = await read(st => !!st.projects.get(name));
  if (!exists) return json(c, 404, { error: "project not found" });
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
  const exists = await read(st => !!st.projects.get(name));
  if (!exists || !FILE_RE.test(filename)) return bad(c, "bad request");
  await fs.rm(path.join(inboxDir(name), filename), { force: true });
  return json(c, 200, { ok: true });
});

projectsRoutes.post("/api/project/plan", async c => {
  const { name } = await readJson(c, ProjectPlanBody);
  const r = await startPlan(name);
  return r.ok ? json(c, 200, { ok: true }) : bad(c, r.error ?? "Plan başlatılamadı.");
});
