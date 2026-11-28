import { Hono } from "hono";
import * as z from "zod/v4";
import { f, json, readJson, type Env } from "../body.js";
import { INDEX_JS, MODEL_LABEL_RE, NAME_RE, RESERVED, actStore } from "../runtime.js";
import { COLLAB_DIR, type Profile } from "../../store.js";
import { read } from "../../db/tx.js";

const ProfileBody = z.object({
  name: f.text(31),
  model: f.text(80),
  skills: f.any(),
  project: f.text(60),
  enabled: f.bool(),
  extraInstructions: f.text(8000)
});

const ProfileDeleteBody = z.object({
  name: f.text(31)
});

export const profilesRoutes = new Hono<Env>();

profilesRoutes.get("/api/profile/setup", async c => {
  const name = c.req.query("name") ?? "";
  const p = await read(st => st.profiles.get(name));
  if (!p) return json(c, 404, { error: "profile not found" });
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
  return json(c, 200, { server, mcp, prompt });
});

profilesRoutes.post("/api/profile", async c => {
  const b = await readJson(c, ProfileBody);
  if (!NAME_RE.test(b.name)) return json(c, 400, { error: "Ad: 2-31 karakter, harf/rakam/_/- (boşluksuz)." });
  if (RESERVED.has(b.name.toLowerCase())) return json(c, 400, { error: `"${b.name}" ayrılmış bir ad.` });
  if (!b.model || !MODEL_LABEL_RE.test(b.model)) return json(c, 400, { error: "Model adı gerekli (harf, rakam, . _ : / - ve boşluk)." });
  const skills = Array.isArray(b.skills) ? b.skills.filter((x): x is string => typeof x === "string").slice(0, 50) : [];
  const project = b.project || undefined;
  const out = await actStore(st => {
    const prev = st.profiles.get(b.name);
    const p: Profile = {
      name: b.name, model: b.model, mode: "manual", enabled: b.enabled === false ? false : true, skills, useWorktree: false,
      extraInstructions: b.extraInstructions, createdAt: prev?.createdAt ?? new Date().toISOString(),
      ...(project ? { project } : {})
    };
    st.profiles.put(b.name, p);
    return p;
  });
  return json(c, 200, { ok: true, profile: out });
});

profilesRoutes.post("/api/profile/delete", async c => {
  const b = await readJson(c, ProfileDeleteBody);
  await actStore(st => { st.profiles.delete(b.name); });
  return json(c, 200, { ok: true });
});
