import { Hono } from "hono";
import * as z from "zod/v4";
import { f, json, readJson, type Env } from "../body.js";
import { HUMAN, act } from "../runtime.js";
import { saveSkill, deleteSkill, readSkillContent, SKILL_NAME_RE } from "../../skills.js";
import { syncClaudeSkills } from "../../skillsync.js";
import { read } from "../../db/tx.js";
import { t } from "../../i18n/index.js";

const SkillBody = z.object({
  name: f.text(60),
  content: f.raw(120_000),
  description: f.text(600),
  source: f.text(60),
  global: f.flag()
});

const SkillTargetsBody = z.object({
  name: f.text(60),
  levels: f.any(),
  global: f.bool(),
  manager: f.bool()
});

const SkillGlobalBody = z.object({
  name: f.text(60),
  global: f.flag()
});

const SkillDeleteBody = z.object({
  name: f.text(60)
});

const SkillsSyncBody = z.object({
  dry: f.flag()
});

export const skillsRoutes = new Hono<Env>();

skillsRoutes.get("/api/skill", async c => {
  const name = c.req.query("name") ?? "";
  const k = await read(st => st.skills.get(name));
  if (!k) return json(c, 404, { error: "skill not found" });
  return json(c, 200, { ...k, content: await readSkillContent(name, k) });
});

skillsRoutes.post("/api/skill", async c => {
  const b = await readJson(c, SkillBody);
  if (!SKILL_NAME_RE.test(b.name)) return json(c, 400, { error: t("http.skills.nameRule") });
  if (!b.content.trim()) return json(c, 400, { error: t("http.skills.contentEmpty") });
  await saveSkill(HUMAN, { name: b.name, content: b.content, description: b.description || undefined, source: b.source || undefined, global: b.global });
  return json(c, 200, { ok: true });
});

skillsRoutes.post("/api/skill/targets", async c => {
  const b = await readJson(c, SkillTargetsBody);
  const levels = Array.isArray(b.levels) ? [...new Set((b.levels as unknown[]).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 6))].sort() : undefined;
  const ok = await act(st => {
    const k = st.skills.get(b.name);
    if (!k) return false;
    if (b.global !== undefined) k.global = b.global;
    if (b.manager !== undefined) { if (b.manager) k.manager = true; else delete k.manager; }
    if (levels) { if (levels.length) k.levels = levels; else delete k.levels; }
    st.skills.put(b.name, k);
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "skill not found" });
});

skillsRoutes.post("/api/skill/global", async c => {
  const b = await readJson(c, SkillGlobalBody);
  const ok = await act(st => {
    const k = st.skills.get(b.name);
    if (!k) return false;
    k.global = b.global;
    st.skills.put(b.name, k);
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "skill not found" });
});

skillsRoutes.post("/api/skill/delete", async c => {
  const b = await readJson(c, SkillDeleteBody);
  await deleteSkill(HUMAN, b.name);
  return json(c, 200, { ok: true });
});

skillsRoutes.post("/api/skills/sync", async c => {
  const b = await readJson(c, SkillsSyncBody);
  const r = await syncClaudeSkills(HUMAN, { dry: b.dry });
  return json(c, 200, { ok: true, ...r });
});
