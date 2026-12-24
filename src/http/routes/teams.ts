import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { DISPLAY_NAME, act } from "../runtime.js";
import type { State } from "../../store.js";
import { appendChannel, bridgeOwner, checkTeam, ensureBridge, readBridge } from "../../teams.js";
import { agentProfile } from "../../profiles.js";
import { read } from "../../db/tx.js";
import { t } from "../../i18n/index.js";

const TeamBody = z.object({
  name: f.text(40),
  skills: f.list(),
  startAfter: f.list(),
  talksTo: f.list(),
  project: f.text(60),
  profile: f.text(40),
  description: f.text(300),
  instructions: f.text(4000),
  ownsApi: f.flag()
});

const TeamDeleteBody = z.object({
  name: f.text(40)
});

const BridgeSayBody = z.object({
  a: f.text(40),
  b: f.text(40),
  text: f.text(1500)
});

export const teamsRoutes = new Hono<Env>();

teamsRoutes.post("/api/team", async c => {
  const b = await readJson(c, TeamBody);
  const name = b.name;
  const project = b.project;
  const skills = b.skills ?? [];
  const startAfter = (b.startAfter ?? []).filter(n => n !== name);
  const talksTo = (b.talksTo ?? []).filter(n => n !== name);
  const { teams, knownSkills, hasProject, hasProfile } = await read(st => ({
    teams: st.teams.all(),
    knownSkills: st.skills.all(),
    hasProject: !project || !!st.projects.get(project),
    hasProfile: !b.profile || !!agentProfile(st.settings.get(), b.profile)
  }));
  const err = checkTeam(teams, knownSkills, { name, startAfter, skills });
  if (err) return bad(c, err);
  if (!hasProject) return bad(c, t("http.unknownProject", { name: project }));
  if (!hasProfile) return bad(c, t("http.profiles.unknown", { name: b.profile }));
  const existingPeers = await act(st => {
    const prev = st.teams.get(name);
    st.teams.put(name, {
      name,
      skills,
      startAfter,
      talksTo,
      createdAt: prev?.createdAt ?? new Date().toISOString(),
      ...(b.description ? { description: b.description } : {}),
      ...(project ? { project } : {}),
      ...(b.profile ? { profile: b.profile } : {}),
      ...(b.instructions ? { instructions: b.instructions } : {}),
      ...(b.ownsApi ? { ownsApi: true } : {})
    });
    return talksTo.filter(peer => !!st.teams.get(peer));
  });
  for (const peer of existingPeers) await ensureBridge(name, peer);
  return json(c, 200, { ok: true });
});

teamsRoutes.post("/api/team/delete", async c => {
  const { name } = await readJson(c, TeamDeleteBody);
  await act(st => {
    st.teams.delete(name);
    for (const [key, t] of Object.entries(st.teams.all())) {
      const startAfter = t.startAfter.filter(n => n !== name);
      const talksTo = t.talksTo.filter(n => n !== name);
      if (startAfter.length !== t.startAfter.length || talksTo.length !== t.talksTo.length) {
        t.startAfter = startAfter;
        t.talksTo = talksTo;
        st.teams.put(key, t);
      }
    }
    for (const t of st.tasks.list({ team: name })) {
      st.tasks.update(t.id, { team: undefined });
    }
  });
  return json(c, 200, { ok: true });
});

teamsRoutes.get("/api/bridge", async c => {
  const a = c.req.query("a") ?? "", b = c.req.query("b") ?? "";
  const owner = await read(st => {
    const ta = st.teams.get(a), tb = st.teams.get(b);
    if (!ta || !tb || a === b) return null;
    return bridgeOwner({ teams: { [a]: ta, [b]: tb } } as State, a, b);
  });
  if (owner === null) return json(c, 404, { error: "team not found" });
  const v = await readBridge(a, b, 60_000, 20_000);
  return json(c, 200, { ...v, owner });
});

teamsRoutes.post("/api/bridge/say", async c => {
  const { a, b, text } = await readJson(c, BridgeSayBody);
  const ok = !!text && a !== b && await read(st => !!st.teams.get(a) && !!st.teams.get(b));
  if (!ok) return bad(c, t("http.teams.missing"));
  await appendChannel(a, b, t("http.teams.userAuthor", { name: DISPLAY_NAME }), text);
  return json(c, 200, { ok: true });
});
