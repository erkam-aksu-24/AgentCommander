#!/usr/bin/env node
/**
 * Dashboard + dispatcher for the shared workspace (http://127.0.0.1:4777, localhost only).
 * Started by the desktop launcher (launcher/); `npm run dashboard` also works.
 *  - live board of tasks / messages / locks / notes, task details and run history
 *  - team table: difficulty levels 1-6 -> engine (Antigravity `agy` or Claude) + model, manager model, parallelism, safety switches
 *  - projects: folder, brief, uploaded requirement files (PDF/MD), "Plan" button (the manager writes the roadmap and creates leveled tasks)
 *  - the dispatcher that runs workers and the manager
 */
import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { createApp } from "./http/app.js";
import { HttpError } from "./http/body.js";
import {
  PORT, PREVIEW_PORT, ALLOWED_HOSTS, viewer, preview
} from "./http/runtime.js";
import { COLLAB_DIR, readState, withState } from "./store.js";
import { startDispatcher, activeRunCount, setHoldNewWork } from "./dispatcher.js";
import { resolveWebFile } from "./webstatic.js";
import { sttStop } from "./stt.js";
import { staticFile } from "./changes.js";
import { hasMessages, readChatLines, restoreProjectChat } from "./chat.js";

const ASSET_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/assets");
const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "web");
const ASSET_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png" };

function send(res: http.ServerResponse, code: number, body: string, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}
const json = (res: http.ServerResponse, code: number, v: unknown) => send(res, code, JSON.stringify(v));
/** The page for an unknown address: same look as the panel, with a way back. */
const NOT_FOUND_PAGE = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sayfa bulunamadı · Ajan Komuta Merkezi</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e6edf3;font:400 15px/1.5 system-ui,sans-serif}main{text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px;font-weight:600}p{margin:6px 0;color:#9aa4b2}a{color:#a5b4fc}</style></head><body><main><h1>Sayfa bulunamadı</h1><p>Bu adres panelde yok.</p><p><a href="/">Panoya dön</a></p></main></body></html>`;

async function readBody(req: http.IncomingMessage, limit = 400_000): Promise<Record<string, unknown>> {
  const cl = Number(req.headers["content-length"]);
  if (Number.isFinite(cl) && cl > limit) throw new HttpError(413, "body too large");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new HttpError(413, "body too large");
    chunks.push(buf);
  }
  const raw = chunks.length ? Buffer.concat(chunks, size).toString("utf8") : "";
  let v: unknown = {};
  if (raw) {
    try { v = JSON.parse(raw); } catch (e) { throw new HttpError(400, (e as Error).message); }
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new HttpError(400, "expected a JSON object");
  return v as Record<string, unknown>;
}


/**
 * Second, read-only listener (PORT+1) that serves the selected source's folder as a normal website. It is a different origin than the
 * dashboard, so a previewed page cannot call the dashboard API; only the dashboard may frame it (frame-ancestors).
 */
const previewServer = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${PREVIEW_PORT}` && host !== `localhost:${PREVIEW_PORT}`) return send(res, 403, "bad host", "text/plain");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "method not allowed", "text/plain");
    if (!preview.dir) return send(res, 404, "Henüz bir önizleme kaynağı seçilmedi. Panelde Canlı sekmesinden seçin.", "text/plain; charset=utf-8");
    const u = new URL(req.url ?? "/", `http://${host}`);
    const r = await staticFile(preview.dir, u.pathname);
    res.writeHead(r.status, { "Content-Type": r.type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `frame-ancestors http://127.0.0.1:${PORT} http://localhost:${PORT}` });
    res.end(req.method === "HEAD" ? undefined : r.body);
  } catch { send(res, 500, "error", "text/plain"); }
});
previewServer.on("error", e => { preview.up = false; console.error(`Preview server not started: ${e.message}`); });
previewServer.listen(PREVIEW_PORT, "127.0.0.1", () => { preview.up = true; });

/**
 * Panel lifecycle. The server exists for the panel: the page polls /api/state every 1.5 s and sends a goodbye beacon when its window closes.
 * Once the panel has been opened and then left, no new work is started; when the last running job has finished, the process exits and
 * frees its ports (HTTP and preview). A server that was never opened (e.g. the login autostart) keeps running as before.
 */
const VIEWER_EXIT_GRACE_MS = 10_000; // a reload says goodbye and reconnects within this time
function shutdownNow(reason: string) {
  console.error(`Shutting down: ${reason}`);
  sttStop();
  previewServer.close();
  server.close();
  setTimeout(() => process.exit(0), 500);
}
setInterval(() => {
  const goneAt = viewer.goneAt();
  setHoldNewWork(goneAt > 0);
  if (goneAt && Date.now() - goneAt >= VIEWER_EXIT_GRACE_MS && activeRunCount() === 0) shutdownNow("panel closed, no running jobs");
}, 3000).unref();

async function legacyHandler(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  try {
    // DNS-rebinding / CSRF guard: only our own origin may talk to us.
    if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) return send(res, 403, "bad host", "text/plain");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

    if (req.method === "GET") {
      if (url.pathname === "/yeni" || url.pathname.startsWith("/yeni/")) { // old preview address: keep bookmarks working (the #fragment survives the redirect)
        res.writeHead(302, { Location: "/", "Cache-Control": "no-store" });
        return void res.end();
      }
      const rel = url.pathname === "/" ? "" : url.pathname.startsWith("/app/") ? url.pathname.slice(1) : null; // React UI (dist/web)
      if (rel !== null) {
        const f = resolveWebFile(WEB_DIR, rel);
        if (!f) return send(res, 404, "not found", "text/plain");
        try {
          const buf = await fs.readFile(f.file);
          res.writeHead(200, { "Content-Type": f.type, "Cache-Control": f.cache, "X-Content-Type-Options": "nosniff" });
          return void res.end(buf);
        } catch { return send(res, 404, path.basename(f.file) === "index.html" ? "Arayüz derlenmemiş: npm run build" : "not found", "text/plain"); }
      }
      if (url.pathname.startsWith("/assets/")) {
        const file = url.pathname.slice("/assets/".length);
        const type = ASSET_TYPES[path.extname(file)];
        if (!/^[\w-]+\.(svg|png)$/.test(file) || !type) return send(res, 404, "not found", "text/plain");
        try {
          const buf = await fs.readFile(path.join(ASSET_DIR, file));
          res.writeHead(200, { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" });
          return void res.end(buf);
        } catch { return send(res, 404, "not found", "text/plain"); }
      }
    }

    if (req.method === "POST") {
      const origin = req.headers.origin;
      if (origin) {
        let originHost: string;
        try { originHost = new URL(origin).host; } catch { return send(res, 403, "bad origin", "text/plain"); }
        if (!ALLOWED_HOSTS.has(originHost)) return send(res, 403, "bad origin", "text/plain");
      }
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415, "json only", "text/plain");
      await readBody(req); // keeps the 400/413 answers for unknown POST paths until this handler is removed
    }
    send(res, 404, NOT_FOUND_PAGE, "text/html; charset=utf-8");
  } catch (e) {
    json(res, e instanceof HttpError ? e.status : 500, { error: (e as Error).message });
  }
}

const server = http.createServer(getRequestListener(createApp(legacyHandler).fetch));

async function restoreAllProjectChats(): Promise<void> {
  const s0 = await readState();
  const entries = await Promise.all(
    Object.values(s0.projects)
      .filter(p => !hasMessages(s0, p.name))
      .map(async p => ({ name: p.name, lines: await readChatLines(p.path) }))
  );
  const nonEmpty = entries.filter(e => e.lines.length > 0);
  if (!nonEmpty.length) return;
  await withState("dispatcher", "system", s => {
    for (const { name, lines } of nonEmpty) {
      const p = s.projects[name];
      if (p) restoreProjectChat(s, p, lines);
    }
  });
}

server.listen(PORT, "127.0.0.1", () => {
  console.error(`Dashboard: http://127.0.0.1:${PORT}  (state dir: ${COLLAB_DIR})`);
  void restoreAllProjectChats().catch(() => undefined);
  startDispatcher(m => console.error(m));
});
server.on("error", e => { console.error("Dashboard server error:", (e as Error).message); process.exit(1); });
