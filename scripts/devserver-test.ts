/**
 * Dev server detection and lifecycle: pure helpers, then a fake project whose "dev" script serves on $PORT, then (if present) this repo's
 * own Vite panel via its dev:web script. Run: npm run test:devserver
 */
import { strict as assert } from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectDev, detectFramework, devStatus, findUrl, pmArgs, portArgs, startDev, stopDev } from "../src/devserver.js";

assert.deepEqual(findUrl("  \x1b[32m➜\x1b[39m  Local:   http://localhost:5174/\n"), { url: "http://localhost:5174/", port: 5174 });
assert.deepEqual(findUrl("ready - started server on 0.0.0.0:3000, url: http://0.0.0.0:3000"), { url: "http://127.0.0.1:3000/", port: 3000 });
assert.deepEqual(findUrl("Local: http://127.0.0.1:4321/app/"), { url: "http://127.0.0.1:4321/app/", port: 4321 });
assert.equal(findUrl("Network: http://192.168.1.4:5173/"), null);
assert.equal(detectFramework("vite --config x", {}), "vite");
assert.equal(detectFramework("next dev", {}), "next");
assert.equal(detectFramework("node server.js", { "react-scripts": "5" }), "cra");
assert.deepEqual(pmArgs("npm", "dev", ["--port", "1"]), ["run", "dev", "--", "--port", "1"]);
assert.deepEqual(pmArgs("pnpm", "dev", ["--port", "1"]), ["run", "dev", "--port", "1"]);
assert.deepEqual(pmArgs("npm", "dev", []), ["run", "dev"]);
assert.deepEqual(portArgs("unknown", 1), []);

const waitFor = async (src: string, ms: number) => {
  const end = Date.now() + ms;
  for (;;) {
    const s = devStatus(src)!;
    if (s.state !== "starting" || Date.now() > end) return s;
    await new Promise(r => setTimeout(r, 300));
  }
};

// Fake project: plain node server, prints nothing useful, so the port probe must find it.
const dir = mkdtempSync(path.join(os.tmpdir(), "devsrv-"));
writeFileSync(path.join(dir, "server.js"), `require("http").createServer((q,s)=>s.end("hello dev")).listen(+process.env.PORT,"127.0.0.1",()=>console.log("listening"));`);
writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { build: "x", start: "node server.js", "dev:api": "node server.js" } }));
const det = await detectDev(dir);
assert.equal(det.ok, true);
assert.deepEqual(det.scripts, ["start", "dev:api"]);
assert.equal(det.script, "start");
await assert.rejects(startDev("proj:fake", dir, "build"));
let st = await startDev("proj:fake", dir);
assert.equal(st.state, "starting");
st = await waitFor("proj:fake", 20_000);
assert.equal(st.state, "running", st.log);
assert.equal(await (await fetch(st.url)).text(), "hello dev");
assert.equal(stopDev("proj:fake"), true);
// Killing the tree (taskkill /T on Windows) is asynchronous: wait until the port stops answering instead of a fixed pause.
{
  const deadline = Date.now() + 15_000;
  let closed = false;
  while (!closed && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 250));
    closed = await fetch(st.url, { signal: AbortSignal.timeout(2_000) }).then(() => false, () => true);
  }
  assert.ok(closed, "dev server still answers 15 s after stopDev");
}
console.log("fake project ok:", st.command, st.url);

// Real Vite: this repository's panel.
const repo = path.resolve(import.meta.dirname, "..");
const v = await startDev("proj:self", repo, "dev:web");
const vs = await waitFor("proj:self", 60_000);
assert.equal(vs.state, "running", vs.log);
const html = await (await fetch(vs.url)).text();
assert.match(html, /<div id="root"|<script/i);
stopDev("proj:self");
console.log("vite ok:", v.command, "->", vs.url);
console.log("devserver tests passed");
