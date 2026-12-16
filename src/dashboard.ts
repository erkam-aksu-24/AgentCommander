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
import { RequestError, getRequestListener } from "@hono/node-server";
import { SECURITY_HEADERS, createApp } from "./http/app.js";
import { PORT, PREVIEW_PORT, viewer, preview } from "./http/runtime.js";
import { COLLAB_DIR } from "./store.js";
import { startDispatcher, activeRunCount, setHoldNewWork, stopAll } from "./dispatcher.js";
import { sttStop } from "./stt.js";
import { staticFile } from "./changes.js";
import { hasMessages, readChatLines, restoreProjectChat } from "./chat.js";
import { activeBackend, read, setStoreRole, storeStatus, write } from "./db/tx.js";
import { claudeEngine, listEngines, setEnginesForTest, type EngineAdapter, type EngineStatus } from "./engines/index.js";
import { setLoginLauncherForTest } from "./engines/status.js";
import { stopAllDev } from "./devserver.js";

setStoreRole("dashboard");

// Test hook (scripts/api-test.ts): adds engines that never start a process; every login "opens" nothing and stays open.
if (process.env.COLLAB_FAKE_ENGINES === "1") {
  const fake = (id: string, state: EngineStatus["state"]): EngineAdapter => ({
    ...claudeEngine, id, label: id, canManage: false,
    run: () => { throw new Error("fake engine"); },
    status: async () => ({ state })
  });
  let fakeSetupIndex = "";
  setEnginesForTest([
    ...listEngines(),
    fake("fake-ready", "ready"),
    fake("fake-missing", "missing"),
    { ...fake("fake-fail", "ready"), exe: () => "tool-on-path", status: async () => { throw new Error("status check failed"); } },
    {
      ...fake("fake-setup", "ready"),
      canManage: true,
      managerSetup: {
        status: async indexJs => ({ state: fakeSetupIndex && fakeSetupIndex === indexJs && indexJs.endsWith("/dist/index.js") ? "ok" : "missing", legacy: [] }),
        install: async indexJs => { fakeSetupIndex = indexJs; }
      }
    },
    {
      ...fake("fake-setup-missing", "missing"),
      managerSetup: {
        status: async () => ({ state: "ok", legacy: ["should-not-be-called"] }),
        install: async () => undefined
      }
    },
    {
      ...fake("fake-setup-fail", "ready"),
      managerSetup: {
        status: async () => { throw new Error("setup status failed"); },
        install: async () => { throw new Error("setup install failed"); }
      }
    }
  ]);
  setLoginLauncherForTest(() => undefined);
}

function previewReply(res: http.ServerResponse, code: number, body: string, type = "text/plain") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

/**
 * Second, read-only listener (PORT+1) that serves the selected source's folder as a normal website. It is a different origin than the
 * dashboard, so a previewed page cannot call the dashboard API; only the dashboard may frame it (frame-ancestors).
 */
const previewServer = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${PREVIEW_PORT}` && host !== `localhost:${PREVIEW_PORT}`) return previewReply(res, 403, "bad host");
    if (req.method !== "GET" && req.method !== "HEAD") return previewReply(res, 405, "method not allowed");
    if (!preview.dir) return previewReply(res, 404, "Henüz bir önizleme kaynağı seçilmedi. Panelde Canlı sekmesinden seçin.", "text/plain; charset=utf-8");
    const u = new URL(req.url ?? "/", `http://${host}`);
    const r = await staticFile(preview.dir, u.pathname);
    res.writeHead(r.status, { "Content-Type": r.type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `frame-ancestors http://127.0.0.1:${PORT} http://localhost:${PORT}` });
    res.end(req.method === "HEAD" ? undefined : r.body);
  } catch { previewReply(res, 500, "error"); }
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
  stopAllDev();
  server.close();
  setTimeout(() => process.exit(0), 500);
}
setInterval(() => {
  const goneAt = viewer.goneAt();
  setHoldNewWork(goneAt > 0);
  if (goneAt && Date.now() - goneAt >= VIEWER_EXIT_GRACE_MS && activeRunCount() === 0) shutdownNow("panel closed, no running jobs");
}, 3000).unref();

// Responses made outside the Hono middleware chain carry the same security headers; a 500 never echoes the error text.
const errorHandler = (err: unknown): Response => {
  if (err instanceof RequestError)
    return new Response("bad host", { status: 403, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", ...SECURITY_HEADERS } });
  console.error("Request failed:", err instanceof Error ? err.stack ?? err.message : String(err));
  return new Response(JSON.stringify({ error: "Sunucu hatası (ayrıntı sunucu günlüğünde)." }), {
    status: 500,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS }
  });
};

const server = http.createServer({ requireHostHeader: false }, getRequestListener(createApp().fetch, { errorHandler }));

async function restoreAllProjectChats(): Promise<void> {
  const empty = await read(st => Object.values(st.projects.all()).filter(p => !hasMessages(st, p.name)));
  const entries = await Promise.all(empty.map(async p => ({ name: p.name, lines: await readChatLines(p.path) })));
  const nonEmpty = entries.filter(e => e.lines.length > 0);
  if (!nonEmpty.length) return;
  await write("dispatcher", "system", st => {
    for (const { name, lines } of nonEmpty) {
      const p = st.projects.get(name);
      if (p) restoreProjectChat(st, p, lines);
    }
  });
}

server.listen(PORT, "127.0.0.1", async () => {
  console.error(`Dashboard: http://127.0.0.1:${PORT}  (state dir: ${COLLAB_DIR})`);
  try {
    await activeBackend();
  } catch (e) {
    console.error("Failed to open state store:", e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
  console.error(`State store: ${storeStatus() ?? "ready"} (state.db)`);
  void restoreAllProjectChats().catch(() => undefined);
  startDispatcher(m => console.error(m));
});
server.on("error", e => { console.error("Dashboard server error:", (e as Error).message); process.exit(1); });

// Dev servers and engine runs are child processes of this server (engines run in their own process group on POSIX, so a terminal
// Ctrl+C does not reach them): do not leave them running when it exits. Synchronous kills: an async taskkill would never run here.
process.on("exit", () => { stopAll(true); stopAllDev(); });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => { stopAll(true); stopAllDev(); process.exit(0); });
