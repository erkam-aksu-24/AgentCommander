import { Hono } from "hono";
import * as z from "zod/v4";
import { json, readJson, type Env } from "../body.js";
import { INDEX_JS } from "../runtime.js";
import { getEngine, listEngines, type EngineAdapter, type ManagerSetupState } from "../../engines/index.js";
import { engineStatus, startLogin } from "../../engines/status.js";
import type { ModelInfo } from "../../store.js";

const EngineBody = z.object({});
const missingSetup = (): ManagerSetupState => ({ state: "missing", legacy: [] });

/** One engine as the panel shows it: what it is, whether it is ready, and its models. `force` re-checks both. */
async function engineView(e: EngineAdapter, force = false) {
  const [st, models] = await Promise.all([engineStatus(e.id, force), e.models(force).catch((): ModelInfo[] => [])]);
  const managerSetup = e.managerSetup
    ? st.state === "missing"
      ? missingSetup()
      : await e.managerSetup.status(INDEX_JS).catch(missingSetup)
    : undefined;
  return {
    id: e.id, label: e.label, state: st.state, detail: st.detail, installHint: e.installHint,
    efforts: e.efforts, effortSep: e.effortSep, canManage: e.canManage, ...(e.quotaScope ? { quotaScope: e.quotaScope } : {}),
    managerCommands: e.managerCommands, figma: e.figma, managerNote: e.managerNote,
    permissions: e.permissions, defaults: e.defaults, models,
    ...(managerSetup ? { managerSetup } : {})
  };
}

const unknownEngine = { error: "Bilinmeyen motor" };

export const enginesRoutes = new Hono<Env>();

enginesRoutes.get("/api/engines", async c =>
  json(c, 200, { engines: await Promise.all(listEngines().map(e => engineView(e))) })
);

enginesRoutes.post("/api/engines/:id/login", async c => {
  await readJson(c, EngineBody);
  const r = await startLogin(c.req.param("id"));
  if (r === "unknown") return json(c, 404, unknownEngine);
  if (r === "missing") return json(c, 409, { error: "Araç kurulu değil" });
  if (r === "busy") return json(c, 409, { error: "Giriş penceresi zaten açık" });
  return json(c, 202, { ok: true });
});

enginesRoutes.post("/api/engines/:id/refresh", async c => {
  await readJson(c, EngineBody);
  const e = getEngine(c.req.param("id"));
  return e ? json(c, 200, await engineView(e, true)) : json(c, 404, unknownEngine);
});

enginesRoutes.post("/api/engines/:id/manager-setup", async c => {
  await readJson(c, EngineBody);
  const e = getEngine(c.req.param("id"));
  if (!e) return json(c, 404, unknownEngine);
  if (!e.managerSetup) return json(c, 409, { error: "Bu motor ayrı bağlantı istemez" });
  if ((await engineStatus(e.id)).state === "missing") return json(c, 409, { error: "Araç kurulu değil" });
  try {
    await e.managerSetup.install(INDEX_JS);
  } catch {
    return json(c, 500, { error: "Üst ajan bağlantısı kurulamadı" });
  }
  return json(c, 200, await engineView(e));
});
