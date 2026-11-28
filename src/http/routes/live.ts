import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { PREVIEW_PORT, preview } from "../runtime.js";
import { read } from "../../db/tx.js";
import { fileDiff, listChanges, previewInfo, resolveSource } from "../../changes.js";

const PreviewSelectBody = z.object({
  src: f.text(80)
});

function readForSource(src: string) {
  const m = /^run:(.+)$/.exec(src);
  const runId = m ? Number(m[1]) : NaN;
  return read(st => {
    const run = Number.isInteger(runId) ? st.runs.get(runId) : undefined;
    return { projects: st.projects.all(), runs: run ? [run] : [] };
  });
}

export const liveRoutes = new Hono<Env>();

liveRoutes.get("/api/changes", async c => {
  const srcId = c.req.query("src") ?? "";
  const src = await resolveSource(await readForSource(srcId), srcId);
  if ("error" in src) return json(c, 404, { error: src.error });
  const ch = await listChanges(src);
  return json(c, 200, { ...ch, source: { label: src.label, live: src.live, git: src.git, head: src.head, base: src.base } });
});

liveRoutes.get("/api/changes/diff", async c => {
  const srcId = c.req.query("src") ?? "";
  const src = await resolveSource(await readForSource(srcId), srcId);
  if ("error" in src) return json(c, 404, { error: src.error });
  const d = await fileDiff(src, c.req.query("file") ?? "");
  return "error" in d ? json(c, 404, { error: d.error }) : json(c, 200, d);
});

liveRoutes.get("/api/preview", c =>
  json(c, 200, { up: preview.up, port: PREVIEW_PORT, url: preview.up ? `http://127.0.0.1:${PREVIEW_PORT}/` : "", src: preview.src })
);

liveRoutes.post("/api/preview/select", async c => {
  const { src: srcId } = await readJson(c, PreviewSelectBody);
  if (!preview.up) return bad(c, `Önizleme sunucusu çalışmıyor (port ${PREVIEW_PORT} kullanımda olabilir).`);
  const r = await resolveSource(await readForSource(srcId), srcId);
  if ("error" in r) return bad(c, r.error);
  if (r.head) return bad(c, "Bu çalışmanın klasörü artık yok; önizleme yapılamaz.");
  const info = await previewInfo(r.dir);
  preview.dir = info.root; preview.src = srcId;
  return json(c, 200, { ok: true, url: `http://127.0.0.1:${PREVIEW_PORT}/`, label: r.label, hasIndex: info.hasIndex, ...(info.suggestedUrl ? { suggestedUrl: info.suggestedUrl } : {}) });
});
