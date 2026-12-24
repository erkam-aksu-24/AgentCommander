/** Agent profiles (src/profiles.ts): only the panel can change them; agents have no tool for it. */
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { act } from "../runtime.js";
import { read } from "../../db/tx.js";
import { getEngine } from "../../engines/index.js";
import { knownModels, validModel } from "../../models.js";
import { PROFILES_MAX, PROFILE_SKILLS_MAX, agentProfile, dropProfile } from "../../profiles.js";
import { TEAM_NAME_RE } from "../../teams.js";
import type { AgentProfile } from "../../store.js";
import { t } from "../../i18n/index.js";

const ProfileBody = z.object({
  name: f.text(40),
  description: f.text(300),
  engine: f.text(40),
  model: f.text(200),
  permission: f.text(10),
  skills: f.list(),
  instructions: f.text(4000)
});

const ProfileDeleteBody = z.object({ name: f.text(40) });

export const profilesRoutes = new Hono<Env>();

profilesRoutes.post("/api/agent-profile", async c => {
  const b = await readJson(c, ProfileBody);
  if (!TEAM_NAME_RE.test(b.name)) return bad(c, t("http.profiles.nameRule"));
  if (!getEngine(b.engine)) return bad(c, t("http.unknownEngine"));
  if (!validModel(b.engine, b.model, await knownModels())) return bad(c, t("http.profiles.unknownModel", { model: b.model }));
  const permission = b.permission === "edits" || b.permission === "sandbox" || b.permission === "full" ? b.permission : undefined;
  if (b.permission && !permission) return bad(c, t("http.system.permissionMode"));
  const skills = [...new Set(b.skills ?? [])];
  if (skills.length > PROFILE_SKILLS_MAX) return bad(c, t("http.profiles.maxSkills", { max: PROFILE_SKILLS_MAX }));
  const { settings, library } = await read(st => ({ settings: st.settings.get(), library: st.skills.all() }));
  const unknown = skills.filter(n => !Object.hasOwn(library, n));
  if (unknown.length) return bad(c, t("http.unknownSkill", { names: unknown.slice(0, 5).join(", ") }));
  if (!agentProfile(settings, b.name) && Object.keys(settings.profiles ?? {}).length >= PROFILES_MAX) return bad(c, t("http.profiles.max", { max: PROFILES_MAX }));
  await act(st => {
    const s = st.settings.get();
    const profile: AgentProfile = {
      name: b.name, engine: b.engine, model: b.model, skills,
      createdAt: agentProfile(s, b.name)?.createdAt ?? new Date().toISOString(),
      ...(b.description ? { description: b.description } : {}),
      ...(permission ? { permission } : {}),
      ...(b.instructions ? { instructions: b.instructions } : {})
    };
    s.profiles = { ...s.profiles, [b.name]: profile };
    st.settings.set(s);
  });
  return json(c, 200, { ok: true });
});

profilesRoutes.post("/api/agent-profile/delete", async c => {
  const { name } = await readJson(c, ProfileDeleteBody);
  const ok = await act(st => {
    const s = st.settings.get();
    if (!dropProfile(s, name)) return false;
    st.settings.set(s);
    for (const [key, team] of Object.entries(st.teams.all())) {
      if (team.profile !== name) continue;
      delete team.profile;
      st.teams.put(key, team);
    }
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "profile not found" });
});
