/**
 * End-to-end characterization tests for the dashboard HTTP API (dist/dashboard.js).
 * Starts an isolated server with a temp COLLAB_DIR and free ports, pauses the dispatcher
 * immediately, exercises every endpoint's safe paths and validation errors, then shuts it down.
 *
 * Run: npm run build && npm run test:api
 */
import { strict as assert } from "node:assert";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import http, { type IncomingHttpHeaders } from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { openSql } from "../src/db/sql/store.js";
import type { ChatCard, Settings } from "../src/store.js";
import { MEMORY_DEFAULTS, type MemoryView } from "../src/memory-config.js";
import { lookup } from "../src/i18n/core.js";
import { en } from "../src/i18n/locales/en/index.js";
import { tr } from "../src/i18n/locales/tr/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DASHBOARD_JS = path.join(ROOT, "dist", "dashboard.js");
const WEB_DIR = path.join(ROOT, "dist", "web");

interface ServerHandle {
  port: number;
  previewPort: number;
  dir: string;
  proc: ChildProcess;
  stderr: () => string;
}

interface ReqOpts {
  headers?: Record<string, string>;
  body?: string | Buffer;
  json?: unknown;
  noHost?: boolean;
  /** Send no X-AC-Token even on a state-changing request. */
  noToken?: boolean;
}

interface Resp {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  json: unknown;
}

function normPath(p: string): string {
  try { p = realpathSync.native(p); } catch { /* keep original if missing */ }
  return path.resolve(p.replace(/^\\\\\?\\/, ""));
}

/** Reserves two distinct free ephemeral ports on 127.0.0.1 and releases them for the child process. */
async function findTwoFreePorts(): Promise<[number, number]> {
  const bind = (): Promise<net.Server> => new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => resolve(s));
  });
  const close = (s: net.Server): Promise<void> => new Promise(resolve => s.close(() => resolve()));
  const s1 = await bind();
  const s2 = await bind();
  const p1 = (s1.address() as net.AddressInfo).port;
  const p2 = (s2.address() as net.AddressInfo).port;
  await Promise.all([close(s1), close(s2)]);
  return [p1, p2];
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const low = name.toLowerCase();
  return Object.keys(headers).some(k => k.toLowerCase() === low);
}

// Windows reports an aborted write to a closed socket as ECANCELED (errno -4081) rather than EPIPE/ECONNRESET.
const RESET_CODES = new Set(["ECONNRESET", "EPIPE", "ECONNABORTED", "ECANCELED"]);

function reqOnce(port: number, method: string, rawPath: string, opts: ReqOpts | undefined, pauseFirstMs: number): Promise<Resp> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
    if (!opts?.noHost && !hasHeader(headers, "host")) headers.Host = `127.0.0.1:${port}`;
    if (apiToken && !opts?.noToken && MUTATING.has(method) && !hasHeader(headers, "x-ac-token")) headers["X-AC-Token"] = apiToken;

    let buf: Buffer | undefined;
    if (opts?.json !== undefined) {
      if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
      buf = Buffer.from(JSON.stringify(opts.json), "utf8");
    } else if (opts?.body !== undefined) {
      buf = Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body, "utf8");
    }
    if (buf !== undefined && !hasHeader(headers, "content-length") && !hasHeader(headers, "transfer-encoding")) {
      headers["Content-Length"] = String(buf.length);
    }

    let done = false;
    let gotResponse = false;
    let writeErr: Error | null = null;
    const finish = (v: Resp) => { if (!done) { done = true; resolve(v); } };
    const fail = (e: Error) => { if (!done) { done = true; reject(e); } };

    const r = http.request({
      host: "127.0.0.1",
      port,
      method,
      path: rawPath,
      headers,
      agent: false,
      ...(opts?.noHost ? { setHost: false } : {})
    });
    r.setTimeout(45_000, () => r.destroy(new Error(`Request timed out: ${method} ${rawPath}`)));

    r.on("response", res => {
      gotResponse = true;
      const chunks: Buffer[] = [];
      const complete = () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed: unknown = undefined;
        if (text) { try { parsed = JSON.parse(text); } catch { /* non-JSON body */ } }
        finish({ status: res.statusCode ?? 0, headers: res.headers, text, json: parsed });
      };
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", complete);
      res.on("close", () => {
        if (done) return;
        if (res.complete) return complete();
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const expected = Number(res.headers["content-length"]);
        if (writeErr && res.statusCode && total > 0 && (!Number.isFinite(expected) || total >= expected)) return complete();
        fail(writeErr ?? new Error(`Response closed early: ${method} ${rawPath}`));
      });
      res.on("error", err => {
        const code = (err as NodeJS.ErrnoException).code ?? "";
        if (RESET_CODES.has(code) && res.statusCode && chunks.length > 0) return complete();
        fail(err);
      });
    });

    r.on("error", err => {
      writeErr = err;
      const code = (err as NodeJS.ErrnoException).code ?? "";
      // Server may reply and close early on oversized payloads while the client is still writing.
      if (gotResponse && RESET_CODES.has(code)) return;
      fail(err);
    });

    if (!buf || buf.length === 0) {
      r.end();
      return;
    }
    if (buf.length <= 65_536) {
      r.end(buf);
      return;
    }

    // Stream large payloads in slices so an early 413/500 response can be read before the socket resets.
    const firstSize = pauseFirstMs > 0 ? 4096 : 65_536;
    const chunkSize = buf.length >= 4_000_000 ? 256 * 1024 : 65_536;
    void (async () => {
      try {
        let off = 0;
        let first = true;
        while (off < buf.length) {
          if (done || gotResponse || writeErr || r.destroyed) return;
          const size = first ? firstSize : chunkSize;
          const slice = buf.subarray(off, Math.min(off + size, buf.length));
          off += slice.length;
          const ok = r.write(slice);
          if (!ok) {
            await new Promise<void>(res => {
              const wake = () => { r.off("drain", wake); r.off("close", wake); r.off("error", wake); r.off("response", wake); res(); };
              r.once("drain", wake);
              r.once("close", wake);
              r.once("error", wake);
              r.once("response", wake);
            });
          } else if (first && pauseFirstMs > 0) {
            await new Promise(res => setTimeout(res, pauseFirstMs));
          } else {
            await new Promise(res => setImmediate(res));
          }
          first = false;
        }
        if (!done && !gotResponse && !writeErr && !r.destroyed) r.end();
      } catch { /* handled via request error listener */ }
    })();
  });
}

let activePort = 0;
/** The dashboard's per-process API token, read from the page the way the browser gets it (startServer). */
let apiToken = "";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Headers a browser sends when the user opens the panel (a top-level page load). */
const NAVIGATE = { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document", "Sec-Fetch-Site": "none" };
const tokenFromPage = (html: string) => /<meta name="ac-token" content="([0-9a-f]{64})">/.exec(html)?.[1] ?? "";

async function req(method: string, rawPath: string, opts?: ReqOpts): Promise<Resp> {
  const bodyLen = opts?.json !== undefined
    ? Buffer.byteLength(JSON.stringify(opts.json))
    : opts?.body !== undefined
      ? (Buffer.isBuffer(opts.body) ? opts.body.length : Buffer.byteLength(opts.body))
      : 0;
  try {
    return await reqOnce(activePort, method, rawPath, opts, 0);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    if (bodyLen > 65_536 && RESET_CODES.has(code)) {
      // Retry with a small initial slice + pause so an immediate server rejection arrives cleanly on Windows TCP.
      return await reqOnce(activePort, method, rawPath, opts, 25);
    }
    throw err;
  }
}

function assertJsonHeaders(r: Resp, label: string) {
  assert.equal(r.headers["content-type"], "application/json; charset=utf-8", `${label}: content-type`);
  assert.equal(r.headers["cache-control"], "no-store", `${label}: cache-control`);
  assert.equal(r.headers["x-content-type-options"], "nosniff", `${label}: x-content-type-options`);
}

function assertHtml404(r: Resp, label: string) {
  assert.equal(r.status, 404, `${label}: status`);
  assert.equal(r.headers["content-type"], "text/html; charset=utf-8", `${label}: content-type`);
  assert.equal(r.headers["cache-control"], "no-store", `${label}: cache-control`);
  assert.equal(r.headers["x-content-type-options"], "nosniff", `${label}: x-content-type-options`);
  assert.ok(r.text.includes("Sayfa bulunamadı"), `${label}: body should contain Sayfa bulunamadı`);
}

function assertPlain(r: Resp, status: number, body: string, label: string) {
  assert.equal(r.status, status, `${label}: status`);
  assert.equal(r.headers["content-type"], "text/plain", `${label}: content-type`);
  assert.equal(r.headers["cache-control"], "no-store", `${label}: cache-control`);
  assert.equal(r.headers["x-content-type-options"], "nosniff", `${label}: x-content-type-options`);
  assert.equal(r.text, body, `${label}: body`);
}

async function get(rawPath: string): Promise<Resp> {
  const r = await req("GET", rawPath);
  assertJsonHeaders(r, `GET ${rawPath}`);
  return r;
}

async function post(rawPath: string, body: unknown): Promise<Resp> {
  const r = await req("POST", rawPath, { json: body });
  assertJsonHeaders(r, `POST ${rawPath}`);
  return r;
}

async function startServer(): Promise<ServerHandle> {
  const [port, previewPort] = await findTwoFreePorts();
  const dir = mkdtempSync(path.join(os.tmpdir(), "api-"));
  let errBuf = "";
  const proc = spawn("node", [DASHBOARD_JS], {
    cwd: ROOT,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, PORT: String(port), PREVIEW_PORT: String(previewPort), COLLAB_DIR: dir, HUMAN_NAME: "you",
      // Engines: add the fake ones and point the real tools at files that do not exist, so no claude/agy/codex/opencode process starts.
      COLLAB_FAKE_ENGINES: "1",
      CLAUDE_PATH: path.join(dir, "no-tools", "claude.exe"),
      AGY_PATH: path.join(dir, "no-tools", "agy.exe"),
      CODEX_PATH: path.join(dir, "no-tools", "codex.cmd"),
      OPENCODE_PATH: path.join(dir, "no-tools", "opencode.exe")
    }
  });
  proc.stdout?.on("data", (d: Buffer) => { errBuf = (errBuf + d.toString("utf8")).slice(-8000); });
  proc.stderr?.on("data", (d: Buffer) => { errBuf = (errBuf + d.toString("utf8")).slice(-8000); });

  activePort = port;
  const deadline = Date.now() + 15_000;
  let stateReady = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(`Dashboard exited early with code ${proc.exitCode}\n${errBuf}`);
    }
    try {
      if (!stateReady) {
        const st = await reqOnce(port, "GET", "/api/state", undefined, 0);
        if (st.status === 200) stateReady = true;
      }
      if (stateReady) {
        const pv = await reqOnce(port, "GET", "/api/preview", undefined, 0);
        if (pv.status === 200 && pv.json?.up === true) {
          apiToken = tokenFromPage((await reqOnce(port, "GET", "/", { headers: NAVIGATE }, 0)).text);
          if (!apiToken) throw new Error("the panel page carried no API token");
          return { port, previewPort, dir, proc, stderr: () => errBuf };
        }
      }
    } catch { /* server still starting */ }
    await new Promise(r => setTimeout(r, 100));
  }
  proc.kill();
  rmSync(dir, { recursive: true, force: true });
  throw new Error(`Dashboard did not become ready within 15s\n${errBuf}`);
}

function waitForExit(proc: ChildProcess, timeoutMs: number): Promise<number | null> {
  if (proc.exitCode !== null) return Promise.resolve(proc.exitCode);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { proc.off("exit", onExit); reject(new Error(`Server did not exit within ${timeoutMs}ms`)); }, timeoutMs);
    const onExit = (code: number | null) => { clearTimeout(timer); resolve(code); };
    proc.once("exit", onExit);
  });
}

const passed: string[] = [];
async function test(id: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed.push(id);
  } catch (err) {
    console.error(`FAIL [${id}]:`, err);
    throw err;
  }
}

const srv = await startServer();

try {
  // S1: MUST be the very first request — pauses the dispatcher so nothing ever starts.
  await test("S1", async () => {
    const r = await post("/api/pause", { mode: "now" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
    const st = await get("/api/state");
    assert.equal(st.status, 200);
    assert.equal(st.json.settings.paused, true);
  });

  // Guards (G1–G11)
  await test("G1", async () => {
    const r = await req("GET", "/api/state", { headers: { Host: "evil:1" } });
    assertPlain(r, 403, "bad host", "G1");
  });

  await test("G2", async () => {
    const r = await req("PUT", "/api/state");
    assertHtml404(r, "G2");
  });

  await test("G3", async () => {
    const r = await req("POST", "/api/task", { headers: { Origin: "http://evil.example" }, json: { title: "x" } });
    assertPlain(r, 403, "bad origin", "G3");
  });

  await test("G4", async () => {
    const r = await req("POST", "/api/task", { headers: { Origin: "::bad" }, json: { title: "x" } });
    assertPlain(r, 403, "bad origin", "G4");
  });

  await test("G5", async () => {
    const r = await req("POST", "/api/task", { headers: { "Content-Type": "text/plain" }, body: "hi" });
    assertPlain(r, 415, "json only", "G5");
  });

  await test("G6", async () => {
    const r = await req("POST", "/api/task", { headers: { "Content-Type": "application/json" }, body: "{bozuk" });
    assert.equal(r.status, 400);
    assertJsonHeaders(r, "G6");
    assert.equal(typeof r.json?.error, "string");
    assert.ok(r.json.error.length > 0);
  });

  await test("G7", async () => {
    const r = await req("POST", "/api/task", { headers: { "Content-Type": "application/json" }, body: "[1]" });
    assert.equal(r.status, 400);
    assertJsonHeaders(r, "G7");
    assert.deepEqual(r.json, { error: "expected a JSON object" });
  });

  await test("G8", async () => {
    const body = `{"title":"${"x".repeat(400_001)}"}`;
    const r = await req("POST", "/api/task", { headers: { "Content-Type": "application/json" }, body });
    assert.equal(r.status, 413);
    assertJsonHeaders(r, "G8");
    assert.deepEqual(r.json, { error: "body too large" });
  });

  await test("G9", async () => {
    const r1 = await req("POST", "/api/nope", { json: {} });
    assertHtml404(r1, "G9 json");
    const r2 = await req("POST", "/api/nope", { headers: { "Content-Type": "text/plain" }, body: "{}" });
    assertPlain(r2, 415, "json only", "G9 text/plain");
  });

  await test("G10", async () => {
    const r1 = await req("GET", "/api/task");
    assertHtml404(r1, "G10 GET /api/task");
    const r2 = await req("POST", "/api/state", { json: {} });
    assertHtml404(r2, "G10 POST /api/state");
  });

  await test("G11", async () => {
    const r = await req("GET", "/api/state", { noHost: true });
    assertPlain(r, 403, "bad host", "G11");
  });

  // Security headers (H1): no other site may frame the panel; the error handler's responses carry the same headers.
  await test("H1", async () => {
    for (const [method, p] of [["GET", "/"], ["GET", "/api/state"], ["GET", "/nope"], ["POST", "/api/nope"]] as const) {
      const r = await req(method, p, method === "POST" ? { json: {} } : undefined);
      assert.equal(r.headers["x-frame-options"], "DENY", `H1 ${method} ${p}: x-frame-options`);
      assert.ok(String(r.headers["content-security-policy"]).includes("frame-ancestors 'none'"), `H1 ${method} ${p}: csp`);
    }
    const bad = await req("GET", "/api/state", { headers: { Host: "evil:1" } });
    assert.equal(bad.headers["x-frame-options"], "DENY", "H1 guard responses carry the headers too");
  });

  // Fetch-metadata guard (H2): cross-site and same-site (another port, e.g. the preview server) requests to /api are refused.
  await test("H2", async () => {
    for (const site of ["cross-site", "same-site"]) {
      const g = await req("GET", "/api/models?refresh=1", { headers: { "Sec-Fetch-Site": site } });
      assertPlain(g, 403, "cross-site request", `H2 GET ${site}`);
      const p = await req("POST", "/api/task", { headers: { "Sec-Fetch-Site": site }, json: { title: "x" } });
      assertPlain(p, 403, "cross-site request", `H2 POST ${site}`);
    }
    for (const site of ["same-origin", "none"]) {
      const r = await req("GET", "/api/state", { headers: { "Sec-Fetch-Site": site } });
      assert.equal(r.status, 200, `H2 ${site} is allowed`);
    }
    const page = await req("GET", "/", { headers: { "Sec-Fetch-Site": "cross-site" } });
    assert.equal(page.status, 200, "H2 only /api is guarded (a link from another site still opens the panel)");
  });

  // API token (X1): every state-changing request needs the per-process token that only the panel page carries.
  await test("X1", async () => {
    for (const [method, p] of [["POST", "/api/pause"], ["POST", "/api/shutdown"], ["POST", "/api/task/1/approve"], ["PUT", "/api/state"], ["DELETE", "/api/task/1"], ["PATCH", "/api/settings"],
      ["POST", "/api/memory"], ["POST", "/api/memory/change"], ["POST", "/api/memory/scope"], ["POST", "/api/memory/delete"], ["POST", "/api/memory/run"], ["POST", "/api/memory/note/delete"]] as const) {
      const r = await req(method, p, { json: {}, noToken: true });
      assert.equal(r.status, 403, `X1 ${method} ${p} without token`);
      assertJsonHeaders(r, `X1 ${method} ${p}`);
      assert.ok(String(r.json?.error).includes("Oturum anahtarı"), `X1 ${method} ${p}: ${r.text}`);
      const bad = await req(method, p, { json: {}, headers: { "X-AC-Token": "0".repeat(64) } });
      assert.equal(bad.status, 403, `X1 ${method} ${p} with a wrong token`);
    }
    // With the token the request reaches its route (here: a validation error, not the guard).
    const ok = await req("POST", "/api/task", { json: {} });
    assert.equal(ok.status, 400, "X1 with token the route answers");
    // Reads need no token.
    assert.equal((await req("GET", "/api/state", { noToken: true })).status, 200, "X1 GET works without token");
    // The pagehide beacon cannot carry a header; it is the one exempt path.
    assert.equal((await req("POST", "/api/viewer/bye", { body: "{}", headers: { "Content-Type": "application/json" }, noToken: true })).status, 204);
    await get("/api/state?panel=1"); // the "panel" is back
    // The page carries the token only for a top-level page load; a script's fetch, an iframe or a plain GET gets none.
    const html = readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
    for (const headers of [{}, { "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty" }, { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "iframe" }] as Record<string, string>[]) {
      const r = await req("GET", "/", { headers });
      assert.equal(r.text, html, `X1 no token for ${JSON.stringify(headers)}`);
      assert.ok(!r.text.includes("ac-token"));
    }
    const nav = await req("GET", "/", { headers: NAVIGATE });
    assert.equal(tokenFromPage(nav.text), apiToken, "X1 a navigation gets the token");
    assert.equal(nav.headers["cache-control"], "no-store");
    assert.equal(nav.headers["set-cookie"], undefined, "X1 no cookie: cookies are not port-scoped");
  });

  // Web routes (W1–W6)
  await test("W1", async () => {
    const expected = readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
    const r = await req("GET", "/");
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(r.headers["cache-control"], "no-store");
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.equal(r.text, expected);
  });

  await test("W2", async () => {
    const firstJs = readdirSync(path.join(WEB_DIR, "app")).sort().find(f => f.endsWith(".js"));
    assert.ok(firstJs, "expected at least one .js file in dist/web/app");
    const r = await req("GET", `/app/${firstJs}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-type"], "text/javascript; charset=utf-8");
    assert.equal(r.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.ok(r.text.length > 0);
  });

  await test("W3", async () => {
    const r1 = await req("GET", "/app/..%2fpackage.json");
    assertPlain(r1, 404, "not found", "W3 traversal");
    const r2 = await req("GET", "/app/x");
    assertPlain(r2, 404, "not found", "W3 missing");
  });

  await test("W4", async () => {
    for (const p of ["/yeni", "/yeni/x"]) {
      const r = await req("GET", p);
      assert.equal(r.status, 302, `W4 ${p}: status`);
      assert.equal(r.headers.location, "/", `W4 ${p}: location`);
      assert.equal(r.headers["cache-control"], "no-store", `W4 ${p}: cache-control`);
    }
  });

  await test("W5", async () => {
    const r1 = await req("GET", "/assets/chat.svg");
    assert.equal(r1.status, 200);
    assert.equal(r1.headers["content-type"], "image/svg+xml");
    assert.equal(r1.headers["cache-control"], "public, max-age=3600");
    assert.equal(r1.headers["x-content-type-options"], "nosniff");
    assert.ok(r1.text.includes("<svg"));

    const r2 = await req("GET", "/assets/x.exe");
    assertPlain(r2, 404, "not found", "W5 bad ext");
  });

  await test("W6", async () => {
    const r = await req("GET", "/bilinmeyen");
    assertHtml404(r, "W6");
  });

  // System endpoints (S2–S11)
  await test("S2", async () => {
    const r = await get("/api/state");
    assert.equal(r.status, 200);
    assert.equal(r.json.me, "you");
    assert.equal(normPath(r.json.dir), normPath(srv.dir));
    assert.deepEqual(r.json.running, []);
    assert.equal(r.json.managerBusy, false);
    assert.ok(Array.isArray(r.json.tasks));
  });

  await test("S3", async () => {
    const r = await get("/api/stt");
    assert.equal(r.status, 200);
    assert.equal(typeof r.json.available, "boolean");
    assert.equal(typeof r.json.state, "string");
    assert.ok(r.json.state.length > 0);
  });

  await test("S4", async () => {
    const r = await get("/api/models");
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json.agy));
    assert.ok(Array.isArray(r.json.all));
    assert.ok(Array.isArray(r.json.claude));
    assert.ok(r.json.claude.includes("sonnet"));
  });

  await test("S5", async () => {
    const r = await get("/api/preview");
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, {
      up: true,
      port: srv.previewPort,
      url: `http://127.0.0.1:${srv.previewPort}/`,
      src: ""
    });
  });

  await test("S6", async () => {
    const r = await req("POST", "/api/viewer/bye", { headers: { "Content-Type": "text/plain" }, body: "x" });
    assert.equal(r.status, 204);
    assert.equal(r.text, "");
    assert.equal(r.headers["cache-control"], "no-store");
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    await get("/api/state?panel=1"); // the "panel" is back: without it the server would end itself 10 s later, in the middle of a later test
  });

  await test("S7", async () => {
    const r1 = await req("POST", "/api/transcribe", { headers: { "Content-Type": "application/json" }, body: "{}" });
    assertPlain(r1, 415, "audio only", "S7 json");

    const r2 = await req("POST", "/api/transcribe", {
      headers: { "Content-Type": "audio/webm" },
      body: Buffer.alloc(25_000_001)
    });
    assert.equal(r2.status, 413);
    assertJsonHeaders(r2, "S7 too large");
    assert.deepEqual(r2.json, { error: "kayıt çok uzun" });
  });

  await test("S8", async () => {
    const r1 = await post("/api/command", { text: "durum" });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "Komut / ile başlamalı." });

    const r2 = await post("/api/command", { text: "/durum", project: "yok" });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "Bilinmeyen proje: yok" });

    const r3 = await post("/api/command", { text: "/yardim" });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.json, { ok: true });
    const st3 = await get("/api/state");
    assert.ok(String(st3.json.messages.at(-1)?.text ?? "").startsWith("Komutlar"));

    const r4 = await post("/api/command", { text: "/xyz" });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true });
    const st4 = await get("/api/state");
    assert.ok(String(st4.json.messages.at(-1)?.text ?? "").startsWith("Bilinmeyen komut: /xyz"));

    const r5 = await post("/api/command", { text: "/duraklat" });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json, { ok: true });

    const r6 = await post("/api/command", { text: "/senkronla liste" });
    assert.equal(r6.status, 200);
    assert.deepEqual(r6.json, { ok: true });

    // /model [<engine>:]<model>: a bare model keeps the manager's engine; unknown or non-managing engines get the usage text
    const lastText = async () => String((await get("/api/state")).json.messages.at(-1)?.text ?? "");
    const mgr = async () => (await get("/api/state")).json.settings.manager;
    assert.equal((await post("/api/command", { text: "/model claude:opus" })).status, 200);
    assert.deepEqual(await mgr(), { engine: "claude", model: "opus" });
    assert.equal(await lastText(), "Üst ajan: Claude Code opus");
    assert.equal((await post("/api/command", { text: "/model opus-high" })).status, 200);
    assert.deepEqual(await mgr(), { engine: "claude", model: "opus-high" });
    // switching to a managing engine whose setup is missing is allowed, and appends the setup warning on a new line
    assert.equal((await post("/api/command", { text: "/model fake-setup:sonnet" })).status, 200);
    assert.deepEqual(await mgr(), { engine: "fake-setup", model: "sonnet" });
    assert.equal(
      await lastText(),
      "Üst ajan: fake-setup sonnet\nfake-setup üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla."
    );
    assert.equal((await post("/api/command", { text: "/model claude:opus-high" })).status, 200);
    assert.deepEqual(await mgr(), { engine: "claude", model: "opus-high" });
    assert.equal(await lastText(), "Üst ajan: Claude Code opus-high");
    for (const bad of ["/model ghost:x", "/model fake-ready:sonnet", "/model gpt"]) {
      assert.equal((await post("/api/command", { text: bad })).status, 200);
      assert.ok((await lastText()).startsWith("Kullanım: /model"), `${bad}: ${await lastText()}`);
      assert.deepEqual(await mgr(), { engine: "claude", model: "opus-high" });
    }
    assert.equal((await post("/api/command", { text: "/durum" })).status, 200);
    assert.ok((await lastText()).includes("üst ajan Claude Code opus-high"), await lastText());
  });

  await test("S9", async () => {
    const r1 = await post("/api/message", { text: "" });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "text required" });

    const r2 = await post("/api/message", { text: 5 });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "text required" });

    const r3 = await post("/api/message", { text: "x", project: "yok" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Bilinmeyen proje: yok" });
  });

  await test("S10", async () => {
    const badCases: [unknown, string][] = [
      [{ parallel: 9 }, "Paralel işçi sayısı 0–6 olmalı (0 = duraklat)."],
      [{ manager: { model: "gpt" } }, 'Üst ajan: bilinmeyen model "gpt"'],
      [{ manager: { engine: "ghost", model: "x" } }, "Bilinmeyen motor"],
      [{ manager: { engine: "fake-ready", model: "sonnet" } }, "fake-ready üst ajan olamaz."],
      [{ manager: { engine: "codex" } }, "Üst ajan motoru değişirken model de seçilmeli."],
      [{ permission: "x" }, "İzin modu: edits, sandbox veya full."],
      [{ sandboxAllow: ["bad"] }, "Geçersiz kural: bad — biçim: read_url(adres), read_file(yol), write_file(yol), command(komut)"],
      [{ managerCommands: ["a b"] }, "Komutlar: en fazla 20 adet, yalnızca harf/rakam/. _ - (örn. dotnet, npm)."],
      [{ workerCommands: ["npm test && x"] }, 'Geçersiz komut: "npm test && x". Yalnızca program ve alt komut yazın (örn. npm test); tırnak, *, && gibi işaretler kullanılamaz.'],
      [{ workerCommands: ["bash"] }, '"bash" listeye eklenemez: içinde her komut çalıştırılabilir, bu da Tam izin demektir.'],
      [{ workerCommands: ["git push"] }, '"git push" listeye eklenemez: işi yayımlar veya ortak ayarları değiştirir.'],
      [{ team: { "1": { engine: "claude", model: "nope" } } }, 'Seviye 1: bilinmeyen model "nope"'],
      [{ team: { "1": { engine: "ghost", model: "x" } } }, "Bilinmeyen motor"]
    ];
    for (const [payload, expectedErr] of badCases) {
      const r = await post("/api/settings", payload);
      assert.equal(r.status, 400, `S10 expected 400 for ${JSON.stringify(payload)}`);
      assert.deepEqual(r.json, { error: expectedErr });
    }
    assert.equal((await get("/api/state")).json.settings.workerCommands, undefined, "no command is allowed until the user adds one");
    assert.equal((await post("/api/settings", { workerCommands: [" npm test ", "npm test", ""] })).status, 200);
    assert.deepEqual((await get("/api/state")).json.settings.workerCommands, ["npm test"]);
    assert.equal((await post("/api/settings", { workerCommands: [] })).status, 200);
    assert.equal((await get("/api/state")).json.settings.workerCommands, undefined);
    assert.equal((await get("/api/state")).json.settings.cleanupDays, undefined, "nothing is removed by age until the user asks for it");
    for (const v of [-1, 1.5, 366, "x"]) assert.equal((await post("/api/settings", { cleanupDays: v })).status, 400, `cleanupDays ${v}`);
    assert.equal((await get("/api/state")).json.settings.budget, undefined, "no budget until the user sets one");
    for (const budget of [5, { usd: -1 }, { usd: 1e9 }, { tokens: "x" }]) assert.equal((await post("/api/settings", { budget })).status, 400);
    assert.equal((await post("/api/settings", { budget: { usd: 3, tokens: "100000" } })).status, 200);
    assert.deepEqual((await get("/api/state")).json.settings.budget, { usd: 3, tokens: 100000 });
    assert.equal((await post("/api/settings", { budget: { usd: "", tokens: 0 } })).status, 200);
    assert.equal((await get("/api/state")).json.settings.budget, undefined);
    assert.equal((await post("/api/settings", { cleanupDays: 30 })).status, 200);
    assert.equal((await get("/api/state")).json.settings.cleanupDays, 30);
    assert.equal((await post("/api/settings", { cleanupDays: 0 })).status, 200);
    assert.equal((await get("/api/state")).json.settings.cleanupDays, undefined);

    assert.deepEqual((await get("/api/cleanup")).json, { items: [] });
    const okPick = { project: "x", branch: "collab/x", head: "abc" };
    for (const body of [{}, { mode: "folder", items: [] }, { mode: "all", items: [okPick] }, { mode: "branch", items: [{ ...okPick, branch: "main" }] }, { mode: "branch", items: [{ ...okPick, head: "" }] }, { mode: "branch", items: [null] }]) {
      const r = await post("/api/cleanup", body);
      assert.equal(r.status, 400, JSON.stringify(body)); assert.deepEqual(r.json, { error: "Geçersiz temizlik isteği." });
    }
    const none = await post("/api/cleanup", { mode: "branch", items: [okPick] });
    assert.equal(none.status, 200); assert.equal(none.json.removed, 0); assert.equal(none.json.failed.length, 1);

    const ok = await post("/api/settings", {
      parallel: 1,
      language: "en",
      team: { "1": { engine: "claude", model: "haiku-high" } }
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { ok: true });
    const st = await get("/api/state");
    assert.equal(st.json.settings.parallel, 1);
    assert.equal(st.json.settings.language, "en");
    assert.equal(st.json.settings.team["1"].engine, "claude");
    assert.equal(st.json.settings.team["1"].model, "haiku-high");
    assert.equal(st.json.settings.paused, true);

    // manager without an engine keeps the current engine; with one it switches (when that engine can manage)
    assert.deepEqual((await post("/api/settings", { manager: { model: "sonnet-low" } })).json, { ok: true });
    assert.deepEqual((await get("/api/state")).json.settings.manager, { engine: "claude", model: "sonnet-low" });
    assert.deepEqual((await post("/api/settings", { manager: { engine: "claude", model: "haiku" } })).json, { ok: true });
    assert.deepEqual((await get("/api/state")).json.settings.manager, { engine: "claude", model: "haiku" });
    // naming the current engine without a model is not a change: the model stays
    assert.deepEqual((await post("/api/settings", { manager: { engine: "claude" } })).json, { ok: true });
    assert.deepEqual((await get("/api/state")).json.settings.manager, { engine: "claude", model: "haiku" });

    // long OpenCode model id (>100 chars) in settings team and manager is kept intact
    const longOcModel = "openrouter/organization-with-a-long-name/very-long-model-identifier-for-testing-length-caps-v2:free#high";
    const rLongSet = await post("/api/settings", {
      team: { "2": { engine: "opencode", model: longOcModel } },
      manager: { engine: "opencode", model: longOcModel }
    });
    assert.equal(rLongSet.status, 200, "S10 long opencode settings: " + rLongSet.text);
    const stLong = await get("/api/state");
    assert.equal(stLong.json.settings.team["2"].engine, "opencode");
    assert.equal(stLong.json.settings.team["2"].model, longOcModel);
    assert.deepEqual(stLong.json.settings.manager, { engine: "opencode", model: longOcModel });
    assert.deepEqual((await post("/api/settings", { manager: { engine: "claude", model: "haiku" } })).json, { ok: true });

    // UI language (separate from the agents' `language`): defaults to tr, round-trips, and server messages follow it
    assert.equal(st.json.settings.uiLanguage, "tr");
    const parallelErr = (cat: typeof tr) => lookup(cat, "http.system.parallelRange");
    assert.deepEqual((await post("/api/settings", { parallel: 9 })).json, { error: parallelErr(tr) });
    assert.deepEqual((await post("/api/settings", { uiLanguage: "en" })).json, { ok: true });
    assert.equal((await get("/api/state")).json.settings.uiLanguage, "en");
    assert.equal((await get("/api/state")).json.settings.language, "en", "uiLanguage leaves the agent language alone");
    assert.deepEqual((await post("/api/settings", { parallel: 9 })).json, { error: parallelErr(en) });
    assert.deepEqual((await post("/api/settings", { uiLanguage: "xx" })).json, { ok: true }); // unknown value: ignored
    assert.equal((await get("/api/state")).json.settings.uiLanguage, "en");
    assert.deepEqual((await post("/api/settings", { uiLanguage: "tr" })).json, { ok: true });
    assert.equal((await get("/api/state")).json.settings.uiLanguage, "tr");
    assert.deepEqual((await post("/api/settings", { parallel: 9 })).json, { error: parallelErr(tr) });
  });

  await test("S11", async () => {
    const r1 = await post("/api/run/stop", { id: 999 });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: false });

    const r2 = await post("/api/skills/sync", { dry: true });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.ok, true);
    assert.ok(Array.isArray(r2.json.added));
  });

  // Tasks (T1–T3)
  await test("T1", async () => {
    const r1 = await post("/api/task", { title: "" });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "title required" });

    const r1b = await post("/api/task", { title: 5 });
    assert.equal(r1b.status, 400);
    assert.deepEqual(r1b.json, { error: "title required" });

    const r2 = await post("/api/task", { title: "A", team: "yok" });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "Bilinmeyen takım: yok" });

    const r3 = await post("/api/task", { title: "A", model: "claude:nope" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Bilinmeyen model: claude:nope" });

    const r4 = await post("/api/task", { title: "A", priority: "high", level: 3, model: "claude:sonnet" });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true, id: 1 });

    const r5 = await post("/api/task", { title: "x".repeat(250) });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json, { ok: true, id: 2 });

    const longOcQual = "opencode:openrouter/organization-with-a-long-name/very-long-model-identifier-for-testing-length-caps-v2:free#high";
    assert.ok(longOcQual.length > 105 && longOcQual.length < 120);
    const r6 = await post("/api/task", { title: "Long OC task", model: longOcQual });
    assert.equal(r6.status, 200, "T1 long opencode task: " + r6.text);
    assert.deepEqual(r6.json, { ok: true, id: 3 });

    const st = await get("/api/state");
    const t1 = st.json.tasks.find((t: { id: number }) => t.id === 1);
    const t2 = st.json.tasks.find((t: { id: number }) => t.id === 2);
    const t3 = st.json.tasks.find((t: { id: number }) => t.id === 3);
    assert.equal(t1.priority, "high");
    assert.equal(t1.level, 3);
    assert.equal(t1.model, "claude:sonnet");
    assert.equal(t2.title.length, 200);
    assert.equal(t2.title, "x".repeat(200));
    assert.equal(t3.model, longOcQual);
  });

  await test("T2", async () => {
    const badCases: [unknown, string][] = [
      [{ status: "bogus" }, "bad status"],
      [{ priority: "x" }, "bad priority"],
      [{ level: 9 }, "bad level"],
      [{ dependsOn: [1] }, "Bir görev kendine bağlı olamaz."],
      [{ dependsOn: [99] }, "Bilinmeyen görev: #99"],
      [{ skills: ["yok"] }, "Bilinmeyen beceri: yok"]
    ];
    for (const [payload, expectedErr] of badCases) {
      const r = await post("/api/task/1", payload);
      assert.equal(r.status, 400, `T2 expected 400 for ${JSON.stringify(payload)}`);
      assert.deepEqual(r.json, { error: expectedErr });
    }

    const rEdit = await post("/api/task/1", { note: "n", level: "" });
    assert.equal(rEdit.status, 200);
    assert.deepEqual(rEdit.json, { ok: true });
    const st = await get("/api/state");
    const t1 = st.json.tasks.find((t: { id: number }) => t.id === 1);
    assert.equal(t1.level, undefined);
    assert.ok(t1.log.some((e: { note: string }) => e.note === "n"));

    const rMiss = await post("/api/task/999", { note: "x" });
    assert.equal(rMiss.status, 404);
    assert.deepEqual(rMiss.json, { error: "task not found" });

    const rDep = await post("/api/task/2", { dependsOn: [1] });
    assert.equal(rDep.status, 200);
    assert.deepEqual(rDep.json, { ok: true });

    const rCyc = await post("/api/task/1", { dependsOn: [2] });
    assert.equal(rCyc.status, 400);
    assert.ok(String(rCyc.json.error).startsWith("Bu bağımlılık döngü oluşturur (#"));

    const longOcQual2 = "opencode:openrouter/organization-with-a-long-name/very-long-model-identifier-for-testing-length-caps-v3:free#low";
    const rLongUpd = await post("/api/task/3", { model: longOcQual2 });
    assert.equal(rLongUpd.status, 200, "T2 long opencode task update: " + rLongUpd.text);
    const stUpd = await get("/api/state");
    assert.equal(stUpd.json.tasks.find((t: { id: number }) => t.id === 3)?.model, longOcQual2);
  });

  await test("T3", async () => {
    const r1 = await post("/api/task/delete", { id: 2 });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: true });

    const r2 = await post("/api/task/delete", { id: 2 });
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "task not found" });
  });

  // Teams & bridges (M1–M2)
  await test("M1", async () => {
    const r1 = await post("/api/team", { name: "" });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "Takım adı: en fazla 40 karakter (harf, rakam, boşluk, . _ -)." });

    const r2 = await post("/api/team", { name: "A", project: "yok" });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "Bilinmeyen proje: yok" });

    const r3 = await post("/api/team", { name: "A" });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.json, { ok: true });

    const r4 = await post("/api/team", { name: "B", talksTo: ["A"], startAfter: ["A", " A ", 5] });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true });

    const st = await get("/api/state");
    assert.deepEqual(st.json.teams.B.startAfter, ["A"]);
  });

  await test("M2", async () => {
    const r1 = await get("/api/bridge?a=A&b=B");
    assert.equal(r1.status, 200);
    assert.ok(Object.hasOwn(r1.json, "owner"));
    assert.equal(r1.json.owner, "A");

    const r2 = await get("/api/bridge?a=A&b=A");
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "team not found" });

    const r3 = await post("/api/bridge/say", { a: "A", b: "B", text: "" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Takımlar veya mesaj eksik." });

    const r4 = await post("/api/bridge/say", { a: "A", b: "B", text: "selam" });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true });

    const r5 = await post("/api/team/delete", { name: "B" });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json, { ok: true });
    const st = await get("/api/state");
    assert.equal(st.json.teams.B, undefined);
  });

  // Skills (K1–K2) — verified in src/skills.ts to write only under COLLAB_DIR/skills and state.json
  await test("K1", async () => {
    const r1 = await post("/api/skill", { name: "!!", content: "x" });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "Beceri adı: harf, rakam, boşluk, . _ -" });

    const r2 = await post("/api/skill", { name: "s1", content: "  " });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "İçerik boş." });

    const r3 = await post("/api/skill", { name: "s1", content: "# hi", description: "d" });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.json, { ok: true });

    const r4 = await get("/api/skill?name=s1");
    assert.equal(r4.status, 200);
    assert.ok(String(r4.json.content).includes("# hi"));

    const r5 = await get("/api/skill?name=yok");
    assert.equal(r5.status, 404);
    assert.deepEqual(r5.json, { error: "skill not found" });
  });

  await test("K2", async () => {
    const r1 = await post("/api/skill/targets", { name: "s1", levels: [3, 1, 9], manager: true });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: true });
    const st1 = await get("/api/state");
    assert.deepEqual(st1.json.skills.s1.levels, [1, 3]);
    assert.equal(st1.json.skills.s1.manager, true);

    const r2 = await post("/api/skill/targets", { name: "yok" });
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "skill not found" });

    const r3 = await post("/api/skill/global", { name: "s1", global: true });
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.json, { ok: true });
    const stG = await get("/api/state");
    assert.equal(stG.json.skills.s1.global, true);

    const r4 = await post("/api/skill/global", { name: "yok" });
    assert.equal(r4.status, 404);
    assert.deepEqual(r4.json, { error: "skill not found" });

    const r5 = await post("/api/skill/delete", { name: "s1" });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json, { ok: true });
    const st2 = await get("/api/state");
    assert.equal(st2.json.skills.s1, undefined);
  });

  // Projects (J1–J7) — strictly uses a temp folder under srv.dir
  const projDir = path.join(srv.dir, "proj-empty");
  mkdirSync(projDir, { recursive: true });

  await test("J1", async () => {
    const r1 = await post("/api/project", { name: "/", path: projDir });
    assert.equal(r1.status, 400);
    assert.deepEqual(r1.json, { error: "Proje adı: harf, rakam, boşluk, . _ - (yalnızca noktadan oluşamaz)" });

    for (const name of [".", "..", "...", ". ."]) {
      const rd = await post("/api/project", { name, path: projDir });
      assert.equal(rd.status, 400, `J1 project name ${JSON.stringify(name)} is refused`);
    }

    const r2 = await post("/api/project", { name: "p1", path: path.join(projDir, "yok") });
    assert.equal(r2.status, 400);
    assert.ok(String(r2.json.error).startsWith("Klasör bulunamadı: "));

    const fileInD = path.join(projDir, "not-a-dir.tmp");
    writeFileSync(fileInD, "x");
    const r3 = await post("/api/project", { name: "p1", path: fileInD });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Bu bir klasör değil." });
    unlinkSync(fileInD);

    const r4 = await post("/api/project", { name: "p1", path: projDir });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true, git: false });
  });

  await test("J2", async () => {
    const r1 = await post("/api/project/brief", { name: "p1", brief: "B", conventions: "C" });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: true });

    const g0 = await get("/api/project/gate/suggest?name=p1");
    assert.equal(g0.status, 200);
    assert.deepEqual(g0.json, { commands: [] });
    assert.equal((await get("/api/project/gate/suggest?name=yok")).status, 404);
    assert.equal((await post("/api/project/gate", { name: "p1", enabled: true, commands: [" npm test ", ""] })).status, 200);
    assert.equal((await post("/api/project/gate", { name: "p1", enabled: true, commands: [] })).status, 400, "nothing to run");
    assert.equal((await post("/api/project/gate", { name: "p1", enabled: true, commands: ["a\nb"] })).status, 400, "one line per command");
    assert.equal((await post("/api/project/gate", { name: "yok", enabled: false, commands: [] })).status, 404);
    const gs = (await get("/api/state")).json as { projects: Record<string, { gate?: unknown }> };
    assert.deepEqual(gs.projects.p1!.gate, { enabled: true, commands: ["npm test"] });
    assert.equal((await post("/api/project/gate", { name: "p1", enabled: false, commands: [] })).status, 200);

    const budgetOf = async () => (await get("/api/state")).json as { projects: Record<string, { budget?: unknown }>; budgets: { project: string | null; over: boolean }[] };
    assert.deepEqual((await budgetOf()).budgets, [], "no budget by default");
    assert.equal((await post("/api/project/budget", { name: "p1", budget: { usd: "2.5", tokens: "" } })).status, 200);
    const withBudget = await budgetOf();
    assert.deepEqual(withBudget.projects.p1!.budget, { usd: 2.5 });
    assert.deepEqual(withBudget.budgets.map(b => [b.project, b.over]), [["p1", false]]);
    for (const budget of [undefined, 5, { usd: -1 }, { tokens: "x" }]) assert.equal((await post("/api/project/budget", { name: "p1", budget })).status, 400);
    assert.equal((await post("/api/project/budget", { name: "yok", budget: null })).status, 404);
    assert.equal((await post("/api/project/budget", { name: "p1", budget: null })).status, 200);
    assert.equal((await budgetOf()).projects.p1!.budget, undefined);

    // agent profiles: a level or a team points to one; deleting it takes the references away
    type S = { settings: { team: Record<string, { engine: string; model: string; profile?: string }>; profiles?: Record<string, { permission?: string; skills: string[] }> }; teams: Record<string, { profile?: string }> };
    const st = async () => (await get("/api/state")).json as S;
    const prof = { name: "titiz", engine: "claude", model: "opus-high", instructions: "Test first.", permission: "edits" };
    const level2 = (await st()).settings.team["2"]!;
    assert.equal((await post("/api/agent-profile", prof)).status, 200);
    for (const bad of [{ name: "a/b" }, { engine: "ghost" }, { model: "no-such-model" }, { permission: "root" }, { skills: ["yok-beceri"] }]) assert.equal((await post("/api/agent-profile", { ...prof, ...bad })).status, 400, JSON.stringify(bad));
    assert.deepEqual(Object.keys((await st()).settings.profiles!), ["titiz"]);
    assert.equal((await post("/api/settings", { team: { "2": { profile: "yok" } } })).status, 400);
    assert.equal((await post("/api/settings", { team: { "2": { profile: "titiz" } } })).status, 200);
    assert.deepEqual((await st()).settings.team["2"], { ...level2, profile: "titiz" }, "the level keeps its own model underneath");
    assert.equal((await post("/api/team", { name: "profilli", profile: "yok" })).status, 400);
    assert.equal((await post("/api/team", { name: "profilli", profile: "titiz" })).status, 200);
    assert.equal((await st()).teams.profilli!.profile, "titiz");
    assert.equal((await post("/api/agent-profile/delete", { name: "yok" })).status, 404);
    assert.equal((await post("/api/agent-profile/delete", { name: "titiz" })).status, 200);
    const gone = await st();
    assert.equal(gone.settings.profiles, undefined);
    assert.deepEqual(gone.settings.team["2"], level2);
    assert.equal(gone.teams.profilli!.profile, undefined);
    assert.equal((await post("/api/team/delete", { name: "profilli" })).status, 200);

    const r2 = await post("/api/project/brief", { name: "yok" });
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "project not found" });

    const r3 = await get("/api/project/files?name=p1");
    assert.equal(r3.status, 200);
    assert.deepEqual(r3.json, { files: [] });

    const r4 = await get("/api/project/files?name=yok");
    assert.equal(r4.status, 404);
    assert.deepEqual(r4.json, { error: "project not found" });
  });

  await test("J2a", async () => {
    type P = { brief?: string; archivedAt?: string };
    const p1 = async () => ((await get("/api/state")).json as { projects: Record<string, P> }).projects.p1!;
    const archive = (on: boolean, name = "p1") => post("/api/project/archive", { name, on });
    const r1 = await archive(true, "yok");
    assert.equal(r1.status, 404);
    assert.deepEqual(r1.json, { error: "project not found" });

    const r2 = await archive(true);
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.json, { ok: true });
    const at = (await p1()).archivedAt;
    assert.equal(typeof at, "string");
    assert.equal((await archive(true)).status, 200);
    assert.equal((await p1()).archivedAt, at, "archiving again keeps the first time");
    assert.equal((await archive(false)).status, 200);
    assert.equal("archivedAt" in await p1(), false);

    // the run record alone blocks archiving: there is no process behind it
    const db = openSql(srv.dir);
    const now = new Date().toISOString();
    const run = await db.write("t", undefined, st => st.runs.insert({ taskId: 999999, agent: "w", model: "m", kind: "worker", project: "p1", startedAt: now, status: "running", workdir: path.join(srv.dir, "nowhere"), output: "" }).id);
    try {
      const busy = await archive(true);
      assert.equal(busy.status, 400);
      assert.ok(String(busy.json.error).includes("p1"), String(busy.json.error));
      assert.equal("archivedAt" in await p1(), false);
      await db.write("t", undefined, st => { st.runs.update(run, { kind: "memory" }); });
      assert.equal((await archive(true)).status, 200, "a memory run does not block archiving");
    } finally {
      db.close();
      // the store cannot delete a run, and the safety check at the end allows no run of ours
      const raw = new DatabaseSync(path.join(srv.dir, "state.db"));
      raw.prepare("DELETE FROM runs WHERE id = ?").run(run);
      raw.close();
    }

    // adding the same name again restores the project and keeps its settings
    const brief = (await p1()).brief;
    assert.equal((await post("/api/project/brief", { name: "p1", brief: "arşivden" })).status, 200);
    assert.equal((await archive(false)).status, 200);
    assert.equal((await archive(true)).status, 200);
    assert.equal((await post("/api/project", { name: "p1", path: projDir })).status, 200);
    const back = await p1();
    assert.equal("archivedAt" in back, false);
    assert.equal(back.brief, "arşivden");
    assert.equal((await post("/api/project/brief", { name: "p1", brief: brief ?? "" })).status, 200);
  });

  await test("J2b", async () => {
    const archive = (on: boolean) => post("/api/project/archive", { name: "p1", on });
    const state = async () => (await get("/api/state")).json as { projects: Record<string, { interview?: unknown }>; tasks: { title: string }[]; messages: { from: string; text: string }[] };
    const lastReply = async () => (await state()).messages.filter(m => m.from === "dispatcher").at(-1)!.text;
    const todo = async () => { assert.equal((await post("/api/command", { text: "/durum" })).status, 200); return Number(/yapılacak (\d+)/.exec(await lastReply())![1]); };
    const added = await post("/api/task", { title: "J2b", project: "p1" });
    assert.equal(added.status, 200);
    const reviewId = (await post("/api/task", { title: "J2b review", project: "p1" })).json.id as number;
    assert.equal((await post(`/api/task/${reviewId}`, { status: "review" })).status, 200);
    // closed after each use: an open handle would hide a failed check behind an error from the clean-up
    const inDb = async <T>(fn: (db: ReturnType<typeof openSql>) => Promise<T>) => { const db = openSql(srv.dir); try { return await fn(db); } finally { db.close(); } };
    const now = new Date().toISOString();
    const [blockedId, removedId] = await inDb(db => db.write("t", undefined, st => ["p1", "kayitsiz"].map(project =>
      st.tasks.insert({ title: "J2b blocked", description: "", status: "blocked", project, triages: 3, assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id))) as [number, number];
    const triages = (id: number) => inDb(db => db.read(st => st.tasks.get(id)!.triages));
    /** Runs /triyaj; the number of blocked tasks it reports. */
    const triage = async () => { assert.equal((await post("/api/command", { text: "/triyaj" })).status, 200); return Number(/^(\d+) engelli görev/.exec(await lastReply())?.[1] ?? 0); };
    let othersBlocked = 0;
    const before = await todo(), tasks = (await state()).tasks.length;

    assert.equal((await archive(true)).status, 200);
    try {
      const refused = { error: "p1 arşivde. Önce arşivden çıkarın." };
      for (const [route, body] of [
        ["/api/task", { title: "x", project: "p1" }],
        ["/api/message", { text: "x", project: "p1" }],
        ["/api/command", { text: "/durum", project: "p1" }],
        ["/api/project/plan", { name: "p1" }],
        ["/api/project/interview/start", { name: "p1" }],
        ["/api/memory/run", { project: "p1" }],
        ["/api/project/interview/apply", { name: "p1", draft: {} }],
        [`/api/task/${reviewId}/review/approve`, {}],
        [`/api/task/${reviewId}/review/changes`, { note: "x" }]
      ] as const) {
        const r = await post(route, body);
        assert.equal(r.status, 400, "J2b " + route);
        assert.deepEqual(r.json, refused, "J2b " + route);
      }
      assert.equal("interview" in (await state()).projects.p1!, false, "the refused interview is rolled back");
      assert.equal(await inDb(db => db.read(st => st.tasks.get(reviewId)!.status)), "review", "a refused review changes nothing");
      const unknown = await post("/api/task", { title: "x", project: "yok" });
      assert.equal(unknown.status, 400);
      assert.deepEqual(unknown.json, { error: "Bilinmeyen proje: yok" });
      assert.equal((await state()).tasks.length, tasks, "nothing was added");
      assert.equal(await todo(), before - 1, "/durum leaves archived tasks out");
      assert.equal((await post("/api/command", { text: "/planla" })).status, 200);
      assert.doesNotMatch(await lastReply(), /\bp1\b/, "/planla lists active projects only");
      othersBlocked = await triage();
      assert.equal(await triages(blockedId), 3, "/triyaj leaves archived tasks alone");
    } finally {
      assert.equal((await archive(false)).status, 200);
      assert.equal((await post("/api/task/delete", { id: added.json.id })).status, 200);
    }
    // restored: the triage and the approval work again
    assert.equal(await triage(), othersBlocked + 1, "/triyaj counts the task again");
    assert.equal(await triages(blockedId), 0);
    assert.equal(await triages(removedId), 3, "/triyaj leaves tasks of a removed project alone");
    assert.equal((await post(`/api/task/${reviewId}/review/approve`, {})).status, 200);
    for (const id of [reviewId, blockedId, removedId]) assert.equal((await post("/api/task/delete", { id })).status, 200);
  });

  await test("J3", async () => {
    const r1 = await get("/api/project/roadmap?name=p1");
    assert.equal(r1.status, 404);
    assert.deepEqual(r1.json, { error: "ROADMAP.md henüz yok" });

    const appDir = path.join(projDir, ".agentcommander");
    mkdirSync(appDir, { recursive: true });
    writeFileSync(path.join(appDir, "ROADMAP.md"), "\uFEFF# R", "utf8");

    const r2 = await get("/api/project/roadmap?name=p1");
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.json, { file: "ROADMAP.md", content: "# R" });

    const r3 = await get("/api/project/roadmap?name=p1&which=report");
    assert.equal(r3.status, 404);
    assert.deepEqual(r3.json, { error: "REPORT.md henüz yok" });
  });

  await test("J4", async () => {
    const r1 = await post("/api/project/upload", { name: "p1", filename: "a.exe", data: "aGk=" });
    assert.equal(r1.status, 400);
    assert.ok(String(r1.json.error).startsWith("Desteklenen dosyalar"));

    const r2 = await post("/api/project/upload", { name: "yok", filename: "a.md", data: "aGk=" });
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "project not found" });

    const r3 = await post("/api/project/upload", { name: "p1", filename: "a.md", data: "" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Dosya boş." });

    const r4 = await post("/api/project/upload", { name: "p1", filename: "a.md", data: "aGk=" });
    assert.equal(r4.status, 200);
    assert.deepEqual(r4.json, { ok: true, bytes: 2 });
    const files = await get("/api/project/files?name=p1");
    assert.equal(files.status, 200);
    assert.ok(files.json.files.some((f: { name: string }) => f.name === "a.md"));

    // 1 MB payload exceeds the default 400 KB limit, verifying the upload-specific body cap.
    const oneMb = Buffer.alloc(1024 * 1024, 65).toString("base64");
    const r5 = await post("/api/project/upload", { name: "p1", filename: "b.md", data: oneMb });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json, { ok: true, bytes: 1024 * 1024 });
  });

  await test("J5", async () => {
    const r1 = await post("/api/project/file/delete", { name: "p1", filename: "a.md" });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: true });

    const r2 = await post("/api/project/file/delete", { name: "yok", filename: "a.md" });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "bad request" });

    const r3 = await post("/api/project/plan", { name: "p1" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: 'Duraklatıldı. Önce üstteki "Devam et"e basın.' });
  });

  await test("J6", async () => {
    const r1 = await post("/api/project/interview/start", { name: "yok" });
    assert.equal(r1.status, 404);
    assert.deepEqual(r1.json, { error: "project not found" });

    const r1b = await post("/api/project/interview/start", { name: "p1", brief: "   " });
    assert.equal(r1b.status, 400);
    assert.deepEqual(r1b.json, { error: "Önce fikrinizi yazın." });

    const r2 = await post("/api/project/interview/answer", { name: "p1" });
    assert.equal(r2.status, 400);
    assert.deepEqual(r2.json, { error: "Şu an cevap beklenmiyor." });

    const r3 = await post("/api/project/interview/answer", { name: "yok" });
    assert.equal(r3.status, 404);
    assert.deepEqual(r3.json, { error: "project not found" });

    const r4 = await post("/api/project/interview/retry", { name: "p1" });
    assert.equal(r4.status, 400);
    assert.deepEqual(r4.json, { error: "Tekrar denenecek bir hata yok." });

    const r5 = await post("/api/project/interview/apply", { name: "p1" });
    assert.equal(r5.status, 400);
    assert.deepEqual(r5.json, { error: "Uygulanacak bir taslak yok." });

    const r6 = await post("/api/project/interview/cancel", { name: "p1" });
    assert.equal(r6.status, 200);
    assert.deepEqual(r6.json, { ok: true });

    const r7 = await post("/api/project/interview/cancel", { name: "yok" });
    assert.equal(r7.status, 404);
    assert.deepEqual(r7.json, { error: "project not found" });
  });

  await test("J7", async () => {
    const r1 = await post("/api/project/delete", { name: "p1" });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.json, { ok: true });

    const r2 = await get("/api/project/files?name=p1");
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "project not found" });
  });

  // Chat cards (C1): answering the manager's questions and creating a proposed project. Cards are seeded straight into state.db.
  await test("C1", async () => {
    const store = openSql(srv.dir);
    const seed = (card: ChatCard) => store.write("manager", "manager", st => st.messages.insert({ from: "manager", to: "all", text: "card", at: new Date().toISOString(), kind: "chat", card }).id);
    const msgs = async () => ((await get("/api/state")).json as { messages: { id: number; from: string; text: string; card?: ChatCard }[] }).messages;
    try {
      const qId = await seed({ type: "questions", questions: [
        { id: "a", header: "Platform", text: "Nerede?", multi: false, options: [{ label: "Web" }, { label: "Masaüstü" }] },
        { id: "b", header: "Giriş", text: "Nasıl?", multi: true, options: [{ label: "E-posta" }, { label: "Google" }] }
      ] });
      const r1 = await post("/api/message/answer", { id: 9999, answers: [] });
      assert.equal(r1.status, 400); assert.deepEqual(r1.json, { error: "Soru bulunamadı." });
      const r2 = await post("/api/message/answer", { id: qId, answers: [{ questionId: "a", selected: ["Web"] }] });
      assert.equal(r2.status, 400); assert.deepEqual(r2.json, { error: "Bütün soruları cevaplayın." });
      const r3 = await post("/api/message/answer", { id: qId, answers: [{ questionId: "a", selected: ["Web"] }, { questionId: "b", selected: ["Google"], other: "GitHub" }] });
      assert.equal(r3.status, 200);
      const after = await msgs();
      const q = after.find(m => m.id === qId)!;
      assert.ok(q.card?.type === "questions" && q.card.answers?.length === 2);
      assert.equal(after.find(m => m.id > qId && m.from === "you")?.text, "Platform: Web\nGiriş: Google, GitHub");
      const r4 = await post("/api/message/answer", { id: qId, answers: [{ questionId: "a", selected: ["Web"] }, { questionId: "b", selected: ["Google"] }] });
      assert.equal(r4.status, 400); assert.deepEqual(r4.json, { error: "Bu sorular artık kapandı." });

      // a newer user message closes an unanswered card
      const q2 = await seed({ type: "questions", questions: [{ id: "a", header: "H", text: "T", multi: false, options: [{ label: "x" }, { label: "y" }] }] });
      assert.equal((await post("/api/message", { to: "manager", text: "boşver, şöyle olsun" })).status, 200);
      const r5 = await post("/api/message/answer", { id: q2, answers: [{ questionId: "a", selected: ["x"] }] });
      assert.equal(r5.status, 400); assert.deepEqual(r5.json, { error: "Bu sorular artık kapandı." });

      // project proposal: dismiss, then create (folder is made), then nothing more
      const target = path.join(srv.dir, "chat-new", "kafe");
      const dismissId = await seed({ type: "project", name: "kafe-x", path: target, brief: "b" });
      assert.equal((await post("/api/message/project", { id: dismissId, create: false })).status, 200);
      const r6 = await post("/api/message/project", { id: dismissId, create: true });
      assert.equal(r6.status, 400); assert.deepEqual(r6.json, { error: "Bu öneri zaten sonuçlandı." });
      const pId = await seed({ type: "project", name: "kafe", path: target, brief: "Kafe rezervasyonu", conventions: "Türkçe",
        draft: { requirements: "# Gereksinimler", agents: "# AGENTS", teams: [] } });
      const r7 = await post("/api/message/project", { id: pId, create: true });
      assert.equal(r7.status, 200, JSON.stringify(r7.json));
      const st = (await get("/api/state")).json as { projects: Record<string, { brief?: string; conventions?: string; interview?: { status: string; draft?: { requirements: string } } }> };
      assert.equal(st.projects.kafe?.brief, "Kafe rezervasyonu");
      assert.equal(st.projects.kafe?.conventions, "Türkçe");
      assert.equal(st.projects.kafe?.interview?.status, "draft");
      assert.equal(st.projects.kafe?.interview?.draft?.requirements, "# Gereksinimler");
      assert.ok(readdirSync(target).length === 0, "the folder exists and is empty");
      const created = (await msgs()).find(m => m.id === pId)!;
      assert.ok(created.card?.type === "project" && created.card.status === "created");
      const sameName = await seed({ type: "project", name: "kafe", path: target, brief: "b" });
      const r8 = await post("/api/message/project", { id: sameName, create: true });
      assert.equal(r8.status, 400); assert.deepEqual(r8.json, { error: "Bu adda bir proje zaten var: kafe" });
      assert.equal((await post("/api/project/archive", { name: "kafe", on: true })).status, 200);
      const r9 = await post("/api/message/project", { id: sameName, create: true });
      assert.equal(r9.status, 400); assert.deepEqual(r9.json, { error: "kafe arşivde. Önce arşivden çıkarın." });
    } finally {
      store.close();
    }
  });

  // Live changes & preview selection (L1) — including git-backed success paths via proj:<name>
  await test("L1", async () => {
    const r1 = await get("/api/changes?src=yok");
    assert.equal(r1.status, 404);
    assert.deepEqual(r1.json, { error: "Geçersiz kaynak." });

    const r2 = await get("/api/changes/diff?src=yok");
    assert.equal(r2.status, 404);
    assert.deepEqual(r2.json, { error: "Geçersiz kaynak." });

    const r3 = await post("/api/preview/select", { src: "yok" });
    assert.equal(r3.status, 400);
    assert.deepEqual(r3.json, { error: "Geçersiz kaynak." });

    // Optional success paths: initialize a temp git repo in projDir and resolve via proj:p1.
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
        cwd: projDir,
        stdio: "pipe",
        windowsHide: true
      });
    git("init", "-q", ".");
    writeFileSync(path.join(projDir, "a.txt"), "one\n", "utf8");
    writeFileSync(path.join(projDir, "index.html"), "<h1>ok</h1>\n", "utf8");
    git("add", "-A");
    git("commit", "-q", "-m", "init");
    writeFileSync(path.join(projDir, "a.txt"), "one\ntwo\n", "utf8");

    const add = await post("/api/project", { name: "p1", path: projDir });
    assert.equal(add.status, 200);
    assert.deepEqual(add.json, { ok: true, git: true });

    const ch = await get("/api/changes?src=proj:p1");
    assert.equal(ch.status, 200);
    assert.equal(ch.json.source.label, "p1");
    assert.equal(ch.json.source.git, true);
    assert.equal(ch.json.source.live, true);
    assert.ok(ch.json.files.some((f: { path: string; status: string }) => f.path === "a.txt" && f.status === "M"));

    const diff = await get("/api/changes/diff?src=proj:p1&file=a.txt");
    assert.equal(diff.status, 200);
    assert.ok(String(diff.json.diff).includes("+two"));
    assert.equal(diff.json.truncated, false);

    const sel = await post("/api/preview/select", { src: "proj:p1" });
    assert.equal(sel.status, 200);
    assert.deepEqual(sel.json, {
      ok: true,
      url: `http://127.0.0.1:${srv.previewPort}/`,
      label: "p1",
      hasIndex: true
    });

    await post("/api/project/delete", { name: "p1" });
  });

  // Engines (E1) — fake-ready / fake-missing come from COLLAB_FAKE_ENGINES; their login opens nothing
  await test("E1", async () => {
    const r = await get("/api/engines");
    assert.equal(r.status, 200);
    const byId = new Map<string, { id: string; [k: string]: unknown }>(r.json.engines.map((e: { id: string }) => [e.id, e]));
    assert.equal(byId.get("fake-ready")?.state, "ready");
    assert.equal(byId.get("fake-missing")?.state, "missing");
    assert.equal(byId.get("fake-fail")?.state, "logged-out", "E1 a failed status check is a status, not a failed list");
    for (const id of ["claude", "agy", "codex", "opencode"]) assert.equal(byId.get(id)?.state, "missing", `E1 ${id} state`);
    const cl = byId.get("claude");
    assert.equal(cl.label, "Claude Code");
    assert.equal(cl.installHint, "https://claude.com/claude-code");
    assert.equal(cl.effortSep, "-");
    assert.ok(cl.efforts.includes("max"));
    assert.equal(cl.canManage, true);
    assert.equal(cl.managerCommands, "enforced");
    assert.equal(cl.figma, true);
    assert.deepEqual(cl.permissions, ["edits", "full"]);
    assert.ok(cl.models.some((m: { id: string }) => m.id === "sonnet"));
    assert.equal(byId.get("codex").effortSep, "@");
    assert.equal(byId.get("codex").managerCommands, "sandboxed");
    assert.equal(byId.get("codex").figma, false);
    assert.equal(byId.get("opencode").effortSep, "#");
    assert.equal(byId.get("opencode").canManage, true);
    assert.equal(byId.get("opencode").managerCommands, "enforced");
    assert.equal(byId.get("opencode").figma, false);
    assert.equal(byId.get("opencode").managerNote, "OpenCode komut kuralları komutun başına bakar; yönlendirme (>) gibi ekleri engellemez.");
    assert.equal(byId.get("agy").canManage, true);
    assert.equal(byId.get("agy").managerCommands, "sandboxed");
    assert.equal(byId.get("agy").figma, false);
    // per-level and manager defaults the panel uses when a level or the manager switches engine
    assert.deepEqual(cl.defaults, {
      levels: { 1: "haiku-low", 2: "haiku-medium", 3: "sonnet-medium", 4: "sonnet-high", 5: "opus-high", 6: "opus-xhigh" },
      manager: "sonnet"
    });
    assert.equal(byId.get("agy").defaults.levels["1"], "gemini-4-hydrogen-low");
    assert.equal(byId.get("agy").defaults.levels["2"], "gemini-4-hydrogen-medium");
    assert.equal(byId.get("agy").defaults.levels["6"], "gemini-4-neon-xhigh");
    assert.equal(byId.get("agy").defaults.manager, undefined);
    assert.equal("defaults" in byId.get("codex"), false);
    assert.equal("defaults" in byId.get("opencode"), false);

    const l1 = await post("/api/engines/fake-ready/login", {});
    assert.equal(l1.status, 202);
    assert.deepEqual(l1.json, { ok: true });
    const l2 = await post("/api/engines/fake-ready/login", {});
    assert.equal(l2.status, 409);
    assert.deepEqual(l2.json, { error: "Giriş penceresi zaten açık" });
    const l3 = await post("/api/engines/fake-missing/login", {});
    assert.equal(l3.status, 409);
    assert.deepEqual(l3.json, { error: "Araç kurulu değil" });
    const l4 = await post("/api/engines/ghost/login", {});
    assert.equal(l4.status, 404);
    assert.deepEqual(l4.json, { error: "Bilinmeyen motor" });

    const f1 = await post("/api/engines/fake-ready/refresh", {});
    assert.equal(f1.status, 200);
    assert.equal(f1.json.id, "fake-ready");
    assert.equal(f1.json.state, "ready");
    const f2 = await post("/api/engines/ghost/refresh", {});
    assert.equal(f2.status, 404);
    assert.deepEqual(f2.json, { error: "Bilinmeyen motor" });
  });

  // Engine manager-setup (E7) — fake-setup flips missing -> ok on install; real agy is missing (no spawn)
  await test("E7", async () => {
    const g1 = await get("/api/engines");
    assert.equal(g1.status, 200);
    const byId1 = new Map<string, { id: string; [k: string]: unknown }>(g1.json.engines.map((e: { id: string }) => [e.id, e]));
    assert.deepEqual(byId1.get("fake-setup")?.managerSetup, { state: "missing", legacy: [] });
    assert.equal("managerSetup" in byId1.get("fake-ready"), false, "E7 engines without managerSetup must omit the field");
    assert.equal("managerSetup" in byId1.get("claude"), false, "E7 claude must omit managerSetup");
    assert.equal("managerSetup" in byId1.get("codex"), false, "E7 codex must omit managerSetup");
    assert.equal("managerSetup" in byId1.get("opencode"), false, "E7 opencode must omit managerSetup");
    // real agy (AGY_PATH points to a non-existent file): missing without spawning
    assert.deepEqual(byId1.get("agy")?.managerSetup, { state: "missing", legacy: [] });
    // missing engine with managerSetup skips status() and reports missing
    assert.deepEqual(byId1.get("fake-setup-missing")?.managerSetup, { state: "missing", legacy: [] });
    // status() error is caught and reported as missing
    assert.deepEqual(byId1.get("fake-setup-fail")?.managerSetup, { state: "missing", legacy: [] });

    const s1 = await post("/api/engines/fake-setup/manager-setup", {});
    assert.equal(s1.status, 200);
    assert.equal(s1.json.id, "fake-setup");
    assert.deepEqual(s1.json.managerSetup, { state: "ok", legacy: [] });

    const g2 = await get("/api/engines");
    assert.equal(g2.status, 200);
    const byId2 = new Map<string, { id: string; [k: string]: unknown }>(g2.json.engines.map((e: { id: string }) => [e.id, e]));
    assert.deepEqual(byId2.get("fake-setup")?.managerSetup, { state: "ok", legacy: [] });

    const sNoSetup = await post("/api/engines/fake-ready/manager-setup", {});
    assert.equal(sNoSetup.status, 409);
    assert.deepEqual(sNoSetup.json, { error: "Bu motor ayrı bağlantı istemez" });

    const sUnknown = await post("/api/engines/nope/manager-setup", {});
    assert.equal(sUnknown.status, 404);
    assert.deepEqual(sUnknown.json, { error: "Bilinmeyen motor" });

    const sAgyMissing = await post("/api/engines/agy/manager-setup", {});
    assert.equal(sAgyMissing.status, 409);
    assert.deepEqual(sAgyMissing.json, { error: "Araç kurulu değil" });

    const sFakeMissing = await post("/api/engines/fake-setup-missing/manager-setup", {});
    assert.equal(sFakeMissing.status, 409);
    assert.deepEqual(sFakeMissing.json, { error: "Araç kurulu değil" });

    const sFail = await post("/api/engines/fake-setup-fail/manager-setup", {});
    assert.equal(sFail.status, 500);
    assert.deepEqual(sFail.json, { error: "Üst ajan bağlantısı kurulamadı" });
  });

  // Approval gate (A1): in permission mode "full", tasks from workers and from automatic manager runs (review/triage) wait for a human.
  await test("A1", async () => {
    const connect = async (agent: string, role: string, extra: Record<string, string> = {}) => {
      const c = new Client({ name: "api-" + agent, version: "1.0.0" });
      await c.connect(new StdioClientTransport({
        command: process.execPath, args: [path.join(ROOT, "dist", "index.js")],
        env: { ...getDefaultEnvironment(), COLLAB_DIR: srv.dir, AGENT_NAME: agent, ROLE: role, ...extra },
        stderr: "ignore"
      }));
      return c;
    };
    const create = async (c: Client, title: string) => {
      const r = await c.callTool({ name: "collab_create_task", arguments: { title } });
      return { isError: !!r.isError, text: (r.content as { text: string }[])[0]!.text };
    };
    const task = async (title: string) => ((await get("/api/state")).json.tasks as { id: number; title: string; needsApproval?: boolean; log: { note: string }[] }[]).find(t => t.title === title)!;
    const before = (await get("/api/state")).json.settings.permission;
    const worker = await connect("w-a1", "worker");
    const review = await connect("manager", "manager", { COLLAB_RUN: "review" });
    const plan = await connect("manager", "manager", { COLLAB_RUN: "plan" });
    try {
      assert.equal((await create(worker, "A1 sandbox")).isError, false);
      assert.equal((await task("A1 sandbox")).needsApproval, undefined, "A1 outside full mode nothing is gated");
      assert.deepEqual((await post("/api/settings", { permission: "full" })).json, { ok: true });
      const w = await create(worker, "A1 worker");
      assert.ok(w.text.includes("awaiting approval"), "A1 the agent is told the task waits: " + w.text);
      assert.equal((await task("A1 worker")).needsApproval, true);
      await create(review, "A1 review");
      assert.equal((await task("A1 review")).needsApproval, true, "A1 an automatic review run is gated");
      await create(plan, "A1 plan");
      assert.equal((await task("A1 plan")).needsApproval, undefined, "A1 a user-started plan run is not gated");
      const id = (await task("A1 worker")).id;
      // What a worker with a shell would try: forge Host/Origin and call the API itself. Without the panel's token it is refused.
      const forged = { headers: { Host: `127.0.0.1:${srv.port}`, Origin: `http://127.0.0.1:${srv.port}`, "Sec-Fetch-Site": "same-origin" }, noToken: true };
      assert.equal((await req("POST", `/api/task/${id}/approve`, { ...forged, json: {} })).status, 403, "A1 approve without the token");
      assert.equal((await req("POST", "/api/settings", { ...forged, json: { permission: "sandbox" } })).status, 403, "A1 settings without the token");
      assert.equal((await task("A1 worker")).needsApproval, true, "A1 the forged approve changed nothing");
      assert.equal((await get("/api/state")).json.settings.permission, "full");
      // ...nor through its own MCP server: no tool approves or changes settings, and a status change keeps the gate.
      const tools = (await worker.listTools()).tools.map(t => t.name);
      assert.ok(!tools.some(n => /approv|setting|permission/i.test(n)), "A1 MCP tools: " + tools.join(","));
      await worker.callTool({ name: "collab_update_task", arguments: { id, status: "todo", note: "please run" } });
      assert.equal((await task("A1 worker")).needsApproval, true, "A1 an MCP update keeps needsApproval");
      const ok = await post(`/api/task/${id}/approve`, {});
      assert.deepEqual(ok.json, { ok: true });
      const approved = await task("A1 worker");
      assert.equal(approved.needsApproval, undefined);
      assert.ok(approved.log.some(l => l.note.startsWith("Onaylandı")));
      assert.equal((await post("/api/task/99999/approve", {})).status, 404);
      // fan-out cap: at most 20 agent-created tasks wait for approval at once
      let refused = "";
      for (let i = 0; i < 25 && !refused; i++) { const r = await create(worker, "A1 fan " + i); if (r.isError) refused = r.text; }
      assert.ok(refused.includes("wait for the user's approval"), "A1 fan-out is capped");
    } finally {
      await Promise.all([worker.close(), review.close(), plan.close()]);
      await post("/api/settings", { permission: before });
    }
  });

  // Review (R1): diff, approve = merge, send back with comments; with "final approval" on, the manager can only recommend.
  await test("R1", async () => {
    const repo = path.join(srv.dir, "r1-proj");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    mkdirSync(repo);
    git("init", "-q", "-b", "main"); git("config", "user.email", "t@example.invalid"); git("config", "user.name", "t");
    writeFileSync(path.join(repo, "a.txt"), "one\n"); git("add", "-A"); git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");
    git("checkout", "-q", "-b", "collab/r1"); writeFileSync(path.join(repo, "b.txt"), "two\n"); git("add", "-A"); git("commit", "-q", "-m", "work"); git("checkout", "-q", "main");
    const now = new Date().toISOString();
    const db = openSql(srv.dir);
    let id = 0, plain = 0;
    try {
      await db.write("t", undefined, st => {
        st.projects.put("r1", { name: "r1", path: repo, git: true });
        id = st.tasks.insert({ title: "R1 task", description: "", status: "review", project: "r1", assignee: "w", createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
        st.runs.insert({ taskId: id, agent: "w", model: "m", kind: "worker", project: "r1", startedAt: now, status: "ok", workdir: path.join(srv.dir, "nowhere"), branch: "collab/r1", baseCommit: base, output: "" });
        plain = st.tasks.insert({ title: "R1 plain", description: "", status: "review", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
      });
    } finally { db.close(); }
    const task = async (n: number) => ((await get("/api/state")).json.tasks as { id: number; status: string; rework?: unknown; opinion?: { note: string }; log: { note: string }[] }[]).find(t => t.id === n)!;

    const info = await get(`/api/task/${id}/review`);
    assert.equal(info.status, 200);
    assert.equal(info.json.mode, "branch");
    assert.deepEqual((info.json.files as { path: string }[]).map(f => f.path), ["b.txt"]);
    const head = info.json.head as string;
    assert.match((await get(`/api/task/${id}/review/diff?file=b.txt&head=${head}`)).json.diff as string, /\+two/);
    assert.equal((await get(`/api/task/${id}/review/diff?file=a.txt&head=${head}`)).status, 404, "R1 only changed files");
    assert.equal((await get("/api/task/99999/review")).status, 404);
    assert.equal((await get("/api/task/x/review")).status, 404);

    // the manager's "done" becomes a recommendation while the user has the final approval
    assert.equal((await post("/api/project/final-approval", { name: "yok", on: true })).status, 404);
    assert.deepEqual((await post("/api/project/final-approval", { name: "r1", on: true })).json, { ok: true });
    const mgr = new Client({ name: "api-r1", version: "1.0.0" });
    await mgr.connect(new StdioClientTransport({
      command: process.execPath, args: [path.join(ROOT, "dist", "index.js")],
      env: { ...getDefaultEnvironment(), COLLAB_DIR: srv.dir, AGENT_NAME: "manager", ROLE: "manager", COLLAB_RUN: "review" }, stderr: "ignore"
    }));
    const update = async (args: Record<string, unknown>) => ((await mgr.callTool({ name: "collab_update_task", arguments: args })).content as { text: string }[])[0]!.text;
    try {
      assert.match(await update({ id, status: "done", note: "looks right" }), /recorded as a recommendation/);
      const t1 = await task(id);
      assert.equal(t1.status, "review");
      assert.equal(t1.opinion?.note, "looks right");
      await update({ id: plain, status: "done" });
      assert.equal((await task(plain)).status, "done", "R1 other tasks are finished by the manager as before");

      // sending back
      assert.equal((await post(`/api/task/${id}/review/changes`, { note: " " })).status, 400);
      assert.equal((await post(`/api/task/${id}/review/changes`, { comments: [{ file: "b.txt", line: 0, text: "x" }] })).status, 400);
      assert.equal((await post(`/api/task/${id}/review/changes`, { note: "x".repeat(8001) })).status, 400);
      const comments = [{ file: "b.txt", line: 1, side: "new", code: "two", text: "three instead" }];
      assert.deepEqual((await post(`/api/task/${id}/review/changes`, { note: "again", comments })).json, { ok: true });
      const t2 = await task(id);
      assert.equal(t2.status, "todo");
      assert.deepEqual((t2.rework as { comments: unknown }).comments, comments);
      assert.match(t2.log.at(-1)!.note, /b\.txt:1 — three instead/);
      assert.equal((await post(`/api/task/${id}/review/changes`, { note: "again" })).status, 409, "R1 no longer in review");
      assert.equal((await post(`/api/task/${id}/review/approve`, { head })).status, 409);

      // the manager sending work back keeps it as well
      await post(`/api/task/${id}`, { status: "review" });
      await update({ id, status: "todo", note: "tests missing" });
      assert.equal(((await task(id)).rework as { note: string }).note, "tests missing");
    } finally { await mgr.close(); }

    // approving merges, but not into an archived project
    await post(`/api/task/${id}`, { status: "review" });
    assert.equal((await post("/api/project/archive", { name: "r1", on: true })).status, 200);
    assert.equal((await post(`/api/task/${id}/review/approve`, { head })).status, 400);
    assert.equal(git("rev-parse", "HEAD"), base, "R1 nothing was merged into the archived project");
    assert.equal((await post("/api/project/archive", { name: "r1", on: false })).status, 200);
    assert.equal((await post(`/api/task/${id}/review/approve`, { head: base })).status, 409, "R1 another version than the one looked at");
    assert.equal((await task(id)).status, "review");
    assert.deepEqual((await post(`/api/task/${id}/review/approve`, { head })).json, { ok: true, merged: true });
    assert.equal((await task(id)).status, "done");
    assert.equal(readFileSync(path.join(repo, "b.txt"), "utf8").trim(), "two");
    assert.equal((await post(`/api/task/${id}/review/approve`, { head })).status, 409);
    assert.equal((await post("/api/task/99999/review/approve", {})).status, 404);
  });

  // Preview files (P1): symlinks out of the folder and dot-files are never served.
  await test("P1", async () => {
    const { staticFile } = await import(pathToFileURL(path.join(ROOT, "dist", "changes.js")).href) as typeof import("../src/changes.js");
    const base = mkdtempSync(path.join(os.tmpdir(), "prev-"));
    try {
      const site = path.join(base, "site"), outside = path.join(base, "secret");
      mkdirSync(site); mkdirSync(outside);
      writeFileSync(path.join(site, "index.html"), "<h1>ok</h1>");
      writeFileSync(path.join(site, ".env"), "KEY=1");
      writeFileSync(path.join(outside, "s.txt"), "secret");
      // A file symlink needs symlink rights on Windows; a directory junction does not. Try each on its own.
      let fileLinked = true, dirLinked = true;
      try { symlinkSync(path.join(outside, "s.txt"), path.join(site, "leak.txt")); } catch { fileLinked = false; }
      try { symlinkSync(outside, path.join(site, "dir"), "junction"); } catch { dirLinked = false; }
      assert.equal((await staticFile(site, "/index.html")).status, 200);
      assert.equal((await staticFile(site, "/.env")).status, 403, "P1 .env is refused");
      assert.equal((await staticFile(site, "/%2eenv")).status, 403, "P1 encoded dot-file is refused");
      assert.equal((await staticFile(site, "/.git/config")).status, 403);
      if (fileLinked) assert.equal((await staticFile(site, "/leak.txt")).status, 403, "P1 file symlink escape is refused");
      if (dirLinked) assert.equal((await staticFile(site, "/dir/s.txt")).status, 403, "P1 directory symlink escape is refused");
    } finally { rmSync(base, { recursive: true, force: true }); }
  });

  // Usage (U1): per-engine summary and the daily soft limits in settings
  await test("U1", async () => {
    const r = await get("/api/usage?days=3");
    assert.equal(r.status, 200);
    assert.equal(r.json.days, 3);
    const claude = r.json.engines.find((e: { engine: string }) => e.engine === "claude");
    assert.ok(claude, "U1 every registered engine is listed even without runs");
    assert.equal(claude.period.runs, 0);
    assert.equal(claude.daily.length, 3);
    assert.equal(claude.warning, "ok");

    for (const [payload, err] of [
      [{ usageLimits: { ghost: 5 } }, "Bilinmeyen motor"],
      [{ usageLimits: { claude: -1 } }, "Günlük sınır 0–10000 arası tam sayı olmalı (0 = sınır yok)."],
      [{ usageLimits: [1] }, "Günlük sınırlar geçersiz."]
    ] as const) {
      const b = await post("/api/settings", payload);
      assert.equal(b.status, 400, `U1 expected 400 for ${JSON.stringify(payload)}`);
      assert.deepEqual(b.json, { error: err });
    }
    assert.deepEqual((await post("/api/settings", { usageLimits: { claude: 40, codex: 10 } })).json, { ok: true });
    assert.deepEqual((await get("/api/state")).json.settings.usageLimits, { claude: 40, codex: 10 });
    assert.equal((await get("/api/usage")).json.engines.find((e: { engine: string }) => e.engine === "claude").limit, 40);
    assert.deepEqual((await post("/api/settings", { usageLimits: { claude: 0 } })).json, { ok: true });
    assert.deepEqual((await get("/api/state")).json.settings.usageLimits, { codex: 10 });
    await post("/api/settings", { usageLimits: { codex: null } });
    assert.equal((await get("/api/state")).json.settings.usageLimits, undefined);
  });

  // Memory (Y1): the panel's records, the settings and the agents' search. No memory agent is ever started: the dispatcher stays paused.
  await test("Y1", async () => {
    const view = async (query = "") => {
      const r = await get("/api/memory" + query);
      assert.equal(r.status, 200, `Y1 GET /api/memory${query}`);
      return r.json as MemoryView;
    };
    const state = async () => (await get("/api/state")).json as { settings: Settings; notes: Record<string, unknown> };
    const add = async (project: string, kind: string, text: string) => {
      const r = await post("/api/memory", { project, kind, text });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return (r.json as { id: number }).id;
    };
    const change = async (body: Record<string, unknown>) => assert.deepEqual((await post("/api/memory/change", body)).json, { ok: true });
    const refused = async (p: string, body: unknown, status: number, error: string) => {
      const r = await post(p, body);
      assert.deepEqual([r.status, r.json], [status, { error }], `Y1 ${p} ${JSON.stringify(body).slice(0, 80)}`);
    };
    const settings = async (memory: unknown) => assert.deepEqual((await post("/api/settings", { memory })).json, { ok: true });

    const dir = path.join(srv.dir, "proj-memory");
    mkdirSync(dir, { recursive: true });
    assert.equal((await post("/api/project", { name: "y1", path: dir })).status, 200);
    const store = openSql(srv.dir);
    const record = (id: number) => store.read(st => st.memories.get(id)!);
    const general: number[] = [];
    const rules = async () => {
      const rule = async (body: Record<string, unknown>) => {
        const r = await post("/api/memory", body);
        assert.equal(r.status, 200, JSON.stringify(r.json));
        return (r.json as { id: number }).id;
      };
      const badTarget = "Geçersiz hedef: yalnızca kuralların hedefi olur (üst ajan, işçiler ya da 1–6 arası seviyeler).";
      const badLink = "Yalnızca bir proje kuralı, geçerli bir genel kuralın yerine geçebilir.";
      const g = await rule({ kind: "preference", text: "Yorumlar Türkçe yazılır", target: { role: "worker", levels: [6, 5] } });
      const own = await rule({ project: "y1", kind: "constraint", text: "Yorumlar İngilizce yazılır", overrides: g });
      assert.deepEqual([(await record(g)).target, (await record(own)).overrides], [{ role: "worker", levels: [5, 6] }, g], "Y1 rule");
      await refused("/api/memory", { kind: "preference", text: "x", target: { role: "worker", levels: [9] } }, 400, badTarget);
      await refused("/api/memory", { project: "y1", kind: "fact", text: "x", target: { role: "manager" } }, 400, badTarget);
      for (const body of [{ kind: "preference", overrides: g }, { project: "y1", kind: "fact", overrides: g }, { project: "y1", kind: "constraint", overrides: own }, { kind: "constraint", overrides: g }])
        await refused("/api/memory", { text: "x", ...body }, 400, badLink);

      const project = await view("?project=y1");
      assert.deepEqual([project.general.map(m => m.id), project.replacedBy], [[g], { [g]: [{ id: own }] }], "Y1 a project lists the general rules");
      assert.deepEqual((await view()).replacedBy, { [g]: [{ id: own }] }, "Y1 the general view shows where a rule is replaced");

      await change({ id: g, target: { role: "manager" } });
      assert.deepEqual((await record(g)).target, { role: "manager" });
      await change({ id: g, pinned: true });
      assert.deepEqual((await record(g)).target, { role: "manager" }, "Y1 another change keeps the target");
      await change({ id: g, target: null, pinned: false });
      assert.ok(!("target" in (await record(g))), "Y1 for everyone again");
      await refused("/api/memory/change", { id: g, target: "herkes" }, 400, badTarget);

      // moving
      const move = async (id: number, to: string) => assert.deepEqual((await post("/api/memory/scope", { id, project: to })).json, { ok: true });
      await move(own, "");
      assert.deepEqual([(await record(own)).project, (await record(own)).kind, (await record(g)).status, (await record(g)).mergedInto], [null, "preference", "stale", own], "Y1 made general");
      await move(own, "y1");
      assert.equal((await record(own)).kind, "constraint", "Y1 the project's own again");
      await refused("/api/memory/scope", { id: own, project: "yok" }, 404, "project not found");
      await refused("/api/memory/scope", { id: 999999 }, 404, "record not found");
      const named = await rule({ project: "y1", kind: "constraint", text: "y1 için kısa yaz" }), wordy = await rule({ project: "y1", kind: "constraint", text: "u".repeat(301) });
      await refused("/api/memory/scope", { id: named }, 400, "Metinde bir projenin adı, klasörü ya da bir görev numarası geçiyor. Genel yapmadan önce metni düzeltin.");
      await refused("/api/memory/scope", { id: wordy }, 400, "Genel kural en çok 300 karakter olabilir. Önce kısaltın.");
      await refused("/api/memory/scope", { id: general[0]!, project: "y1" }, 400, "Yalnızca geçerli bir genel kural ya da sizin sözünüze dayanan bir proje kuralı taşınabilir.");

      // no room left: adding, bringing back and making general are refused, correcting one to be shorter is not
      const full = "Genel kurallara yer kalmadı (en çok 20 kural ve 1800 karakter). Önce birini kısaltın, birleştirin ya da eskitin.";
      const fill: number[] = [];
      for (let i = 0; i < 6; i++) fill.push(await rule({ kind: "preference", text: `${i}`.padEnd(300, "d") }));
      await refused("/api/memory", { kind: "preference", text: "bir tane daha" }, 400, full);
      await refused("/api/memory/change", { id: g, stale: false }, 400, full);
      await refused("/api/memory/scope", { id: own }, 400, full);
      await change({ id: fill[0]!, text: "kısa" });
      await change({ id: g, stale: false });
      for (const id of [...fill, g, own, named, wordy]) assert.deepEqual((await post("/api/memory/delete", { id })).json, { ok: true });
    };
    try {
      const before = await view();
      assert.equal(before.agentRunning, false);
      assert.deepEqual(await view("?project=y1"), { records: [], counts: { active: 0, stale: 0, pinned: 0 }, waiting: 0, agentRunning: false, general: [], replacedBy: {} });
      const missing = await get("/api/memory?project=yok");
      assert.deepEqual([missing.status, missing.json], [404, { error: "project not found" }]);

      // add
      const first = await add("y1", "decision", "  Ödeme ekranında kartlar saklanmasın  ");
      const second = await add("y1", "fact", "Sunucu saat dilimi olarak UTC kullanır");
      const rec = (await view("?project=y1")).records.find(m => m.id === first)!;
      assert.deepEqual([rec.kind, rec.text, rec.origin, rec.edited, rec.status], ["decision", "Ödeme ekranında kartlar saklanmasın", "user", true, "active"]);
      assert.deepEqual(rec.sources.map(s => [s.type, s.id]), [["panel", 0]]);
      general.push(await add("", "constraint", "Y1 genel kayıt: parolalar loga yazılmaz"));
      const after = await view();
      assert.equal(after.counts.active, before.counts.active + 1, "Y1 a record without a project is general");
      assert.equal(after.records[0]!.id, general[0]);
      assert.deepEqual((await view("?project=y1")).records.map(m => m.id), [second, first], "Y1 newest first, only this project's");
      const preference = await add("y1", "preference", "t".repeat(700)); // about the user: kept for every project, and short
      assert.deepEqual([(await record(preference)).text.length, (await record(preference)).project], [300, null], "Y1 preference");
      assert.deepEqual((await post("/api/memory/delete", { id: preference })).json, { ok: true });
      await refused("/api/memory", { project: "y1", kind: "fact", text: "   " }, 400, "Kayıt boş olamaz.");
      await refused("/api/memory", { project: "y1", kind: "dedikodu", text: "metin" }, 400, "Geçersiz kayıt türü.");
      await refused("/api/memory", { project: "yok", kind: "fact", text: "metin" }, 404, "project not found");
      const long = await add("y1", "fact", "a".repeat(700)), module = await add("y1", "module", "b".repeat(700));
      assert.deepEqual([(await record(long)).text.length, (await record(module)).text.length], [600, 700], "Y1 the kind's limit");
      for (const id of [long, module]) assert.deepEqual((await post("/api/memory/delete", { id })).json, { ok: true });
      await refused("/api/memory/delete", { id: long }, 404, "record not found");

      // correct, pin, retire
      const quoted = await store.write("manager", "manager", st => st.memories.insert({
        project: st.memories.get(first)!.project, kind: "request", text: "Raporlar haftalık olsun", origin: "agent", status: "active",
        sources: [{ type: "message", id: 7, quote: "haftalık olsun" }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      }).id);
      await change({ id: quoted, text: "  Raporlar aylık olsun  " });
      const fixed = await record(quoted);
      assert.deepEqual([fixed.text, fixed.origin, fixed.edited], ["Raporlar aylık olsun", "user", true]);
      assert.deepEqual(fixed.sources.map(s => [s.type, s.id, s.quote]), [["message", 7, undefined], ["panel", 0, undefined]]);
      await change({ id: quoted, pinned: true });
      assert.equal((await record(quoted)).pinned, true);
      assert.equal((await view("?project=y1")).counts.pinned, 1);
      await change({ id: quoted, pinned: false });
      assert.ok(!("pinned" in (await record(quoted))), "Y1 unpinned");
      await change({ id: first, stale: true });
      const stale = await view("?project=y1&status=stale");
      assert.deepEqual(stale.records.map(m => m.id), [first]);
      assert.deepEqual(stale.counts, { active: 2, stale: 1, pinned: 0 });
      assert.ok(!(await view("?project=y1")).records.some(m => m.id === first));

      // search: another ending of the word finds the record, within the asked status
      const search = async (q: string, status = "") => (await view(`?project=y1&q=${encodeURIComponent(q)}${status}`)).records.map(m => m.id);
      assert.deepEqual(await search("kartların"), []);
      assert.deepEqual(await search("kartların", "&status=stale"), [first]);
      await store.write("manager", "manager", st => { st.memories.update(first, { mergedInto: second }); });
      await change({ id: first, stale: false });
      const back = await record(first);
      assert.equal(back.status, "active");
      assert.ok(!("mergedInto" in back) || back.mergedInto === undefined, "Y1 brought back");
      assert.deepEqual(await search("kartların"), [first]);
      await refused("/api/memory/change", { id: first, text: " " }, 400, "Kayıt boş olamaz.");
      await refused("/api/memory/change", { id: 999999, text: "metin" }, 404, "record not found");

      // rules: target, taking the place of a general rule, moving between one project and all
      await rules();

      // shared notes
      await store.write("manager", "manager", st => { st.notes.put("y1/not", { content: "x", updatedBy: "manager", updatedAt: new Date().toISOString() }); });
      assert.deepEqual((await post("/api/memory/note/delete", { key: "y1/not" })).json, { ok: true });
      assert.equal((await state()).notes["y1/not"], undefined);
      await refused("/api/memory/note/delete", { key: "y1/not" }, 404, "note not found");

      // the agents' search over MCP
      const mcp = new Client({ name: "api-y1", version: "1.0.0" });
      await mcp.connect(new StdioClientTransport({
        command: process.execPath, args: [path.join(ROOT, "dist", "index.js")],
        env: { ...getDefaultEnvironment(), COLLAB_DIR: srv.dir, AGENT_NAME: "w-y1", ROLE: "worker" }, stderr: "ignore"
      }));
      try {
        const find = async (args: Record<string, string>) => {
          const r = await mcp.callTool({ name: "collab_search_memory", arguments: args });
          return { isError: !!r.isError, text: (r.content as { text: string }[])[0]!.text };
        };
        const hit = await find({ query: "kartların saklanması", project: "y1" });
        assert.equal(hit.isError, false);
        assert.ok(hit.text.includes("- [decision, user, panel] Ödeme ekranında kartlar saklanmasın"), "Y1 MCP hit: " + hit.text);
        assert.deepEqual(await find({ query: "zürafa", project: "y1" }), { isError: false, text: "No records match. Try other words." });
        assert.equal((await find({ query: "kartlar", project: "yok" })).isError, true);
        const usual = await add("", "preference", "Tarihler gün.ay.yıl yazılır"), own = await post("/api/memory", { project: "y1", kind: "constraint", text: "Tarihler ISO biçiminde yazılır", overrides: usual });
        const dates = (await find({ query: "tarihler", project: "y1" })).text;
        assert.ok(dates.includes("ISO biçiminde") && !dates.includes("gün.ay.yıl"), "Y1 MCP: a replaced general rule stays out: " + dates);
        assert.ok((await find({ query: "tarihler" })).text.includes("gün.ay.yıl"), "Y1 MCP: outside the project it applies");
        for (const id of [usual, (own.json as { id: number }).id]) assert.deepEqual((await post("/api/memory/delete", { id })).json, { ok: true });
      } finally { await mcp.close(); }

      // running by hand needs an agent (never called with one: that would start an engine)
      await refused("/api/memory/run", { project: "y1" }, 400, "Önce Modeller sekmesinden bir hafıza ajanı seçin.");

      // settings
      assert.equal((await state()).settings.memory, undefined, "Y1 never set");
      await settings({ idleMinutes: 5 });
      assert.deepEqual((await state()).settings.memory, { ...MEMORY_DEFAULTS, idleMinutes: 5 });
      await settings({ everyMessages: "3", minIntervalMinutes: 0 });
      const stored = { ...MEMORY_DEFAULTS, idleMinutes: 5, everyMessages: 3, minIntervalMinutes: 0 };
      assert.deepEqual((await state()).settings.memory, stored, "Y1 a partial update keeps the rest");
      const range = "Geçersiz değer: mesaj sayısı 1–200, boşta kalma 1–1440 dk, en az aralık 0–1440 dk olmalı.";
      for (const memory of [{ everyMessages: 0 }, { everyMessages: 201 }, { idleMinutes: 0 }, { idleMinutes: 1441 }, { minIntervalMinutes: -1 }, { minIntervalMinutes: 1441 },
        { everyMessages: "" }, { idleMinutes: 1.5 }, { everyMessages: 5, idleMinutes: "x" }, 5]) await refused("/api/settings", { memory }, 400, range);
      await refused("/api/settings", { memory: { agent: { engine: "ghost", model: "sonnet" } } }, 400, "Bilinmeyen motor");
      await refused("/api/settings", { memory: { agent: { engine: "fake-ready", model: "sonnet" } } }, 400, "fake-ready hafıza ajanı olamıyor.");
      await refused("/api/settings", { memory: { agent: { engine: "fake-setup", model: "yok-model" } } }, 400, "Hafıza ajanı için bilinmeyen model: yok-model");
      assert.deepEqual((await state()).settings.memory, stored, "Y1 a refused update stores nothing");
      assert.equal((await state()).settings.paused, true, "Y1 safety: an agent is only set while paused");
      await settings({ agent: { engine: "fake-setup", model: "sonnet" } });
      assert.deepEqual((await state()).settings.memory, { ...stored, agent: { engine: "fake-setup", model: "sonnet" } });
      await settings({ agent: null });
      assert.deepEqual((await state()).settings.memory, stored);

      // what was said while memory was off is not recorded afterwards
      await settings({ enabled: false });
      await store.write("you", "human", st => { st.messages.insert({ from: "you", to: "all", project: "y1", text: "Bunu hafızaya alma, kapalıyken söyledim", at: new Date().toISOString() }); });
      assert.equal((await view("?project=y1")).waiting, 1);
      const count = (await view("?project=y1")).counts.active;
      await settings({ enabled: true });
      assert.deepEqual([(await view("?project=y1")).waiting, (await view("?project=y1")).counts.active], [0, count]);
    } finally {
      const own = await store.read(st => st.projects.get("y1")?.id);
      await store.write("manager", "manager", st => {
        const s = st.settings.get();
        delete s.memory;
        st.settings.set(s);
        for (const m of st.memories.list()) if (general.includes(m.id) || (own && m.project === own)) st.memories.delete(m.id);
      });
      store.close();
      await post("/api/project/delete", { name: "y1" });
    }
  });

  // X2: the token never leaves the server's memory: not in its environment (engine processes inherit that) nor in any file it wrote
  // (state.db, MCP config files, agy settings...).
  await test("X2", async () => {
    if (process.platform === "linux") {
      assert.ok(!readFileSync(`/proc/${srv.proc.pid}/environ`, "latin1").includes(apiToken), "X2 server environment");
    }
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : []);
    const files = walk(srv.dir);
    assert.ok(files.length > 0);
    for (const f of files) assert.ok(!readFileSync(f).includes(apiToken), `X2 token found in ${f}`);
    assert.ok(!srv.stderr().includes(apiToken), "X2 server log");
  });

  // Z: MUST be last — shuts down the temporary server cleanly.
  await test("Z", async () => {
    const st = await get("/api/state");
    assert.deepEqual((st.json.runs as { branch?: string }[]).filter(r => r.branch !== "collab/r1"), [] /* R1 stores one finished run by hand */, "safety: the tests must never start a worker or manager run");
    const r = await post("/api/shutdown", {});
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
    const code = await waitForExit(srv.proc, 3000);
    assert.equal(code, 0);
  });

  console.log(`api-test: ${passed.length} groups passed (${passed.join(", ")})`);
} catch (err) {
  const log = srv.stderr().trim();
  if (log) console.error("Server stderr:\n" + log);
  throw err;
} finally {
  if (srv.proc.exitCode === null && !srv.proc.killed) {
    srv.proc.kill();
    await waitForExit(srv.proc, 3000).catch(() => undefined);
  }
  rmSync(srv.dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
