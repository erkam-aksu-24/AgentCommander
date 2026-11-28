import { Hono } from "hono";
import * as z from "zod/v4";
import { f, json, readJson, type Env } from "../body.js";
import { DISPLAY_NAME, act } from "../runtime.js";
import { readState } from "../../store.js";
import { appendChannel, bridgeOwner, checkTeam, ensureBridge, readBridge } from "../../teams.js";

const TeamBody = z.object({
  name: f.text(40),
  skills: f.list(),
  startAfter: f.list(),
  talksTo: f.list(),
  project: f.text(60),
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

const bad = (c: Parameters<typeof json>[0], msg: string) => json(c, 400, { error: msg });

export const teamsRoutes = new Hono<Env>();

teamsRoutes.post("/api/team", async c => {
  const b = await readJson(c, TeamBody);
  const name = b.name;
  const s0 = await readState();
  const skills = b.skills ?? [];
  const startAfter = (b.startAfter ?? []).filter(n => n !== name);
  const talksTo = (b.talksTo ?? []).filter(n => n !== name);
  const err = checkTeam(s0.teams, s0.skills, { name, startAfter, skills });
  if (err) return bad(c, err);
  const project = b.project;
  if (project && !s0.projects[project]) return bad(c, "Bilinmeyen proje: " + project);
  await act(s => {
    const prev = s.teams[name];
    s.teams[name] = {
      name,
      skills,
      startAfter,
      talksTo,
      createdAt: prev?.createdAt ?? new Date().toISOString(),
      ...(b.description ? { description: b.description } : {}),
      ...(project ? { project } : {}),
      ...(b.instructions ? { instructions: b.instructions } : {}),
      ...(b.ownsApi ? { ownsApi: true } : {})
    };
  });
  for (const peer of talksTo) if ((await readState()).teams[peer]) await ensureBridge(name, peer);
  return json(c, 200, { ok: true });
});

teamsRoutes.post("/api/team/delete", async c => {
  const { name } = await readJson(c, TeamDeleteBody);
  await act(s => {
    delete s.teams[name];
    for (const t of Object.values(s.teams)) {
      t.startAfter = t.startAfter.filter(n => n !== name);
      t.talksTo = t.talksTo.filter(n => n !== name);
    }
    for (const t of s.tasks) if (t.team === name) delete t.team;
  });
  return json(c, 200, { ok: true });
});

teamsRoutes.get("/api/bridge", async c => {
  const a = c.req.query("a") ?? "", b = c.req.query("b") ?? "";
  const s = await readState();
  if (!s.teams[a] || !s.teams[b] || a === b) return json(c, 404, { error: "team not found" });
  const v = await readBridge(a, b, 60_000, 20_000);
  return json(c, 200, { ...v, owner: bridgeOwner(s, a, b) });
});

teamsRoutes.post("/api/bridge/say", async c => {
  const { a, b, text } = await readJson(c, BridgeSayBody);
  const s = await readState();
  if (!text || !s.teams[a] || !s.teams[b] || a === b) return bad(c, "Takımlar veya mesaj eksik.");
  await appendChannel(a, b, `${DISPLAY_NAME} (kullanıcı)`, text);
  return json(c, 200, { ok: true });
});
