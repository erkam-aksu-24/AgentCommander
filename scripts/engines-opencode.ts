/**
 * OpenCode engine adapter tests (imported by scripts/smoke.ts; also runnable directly).
 * Never spawns a real opencode binary: uses injectable fakes and node scripts.
 */
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const { getEngine, listEngines } = await import("../dist/engines/index.js");
const { mergeEnv } = await import("../dist/engines/spawn.js");
const { parseQualified } = await import("../dist/models.js");
const { CONTEXT7_URL } = await import("../dist/context7.js");
const {
  OPENCODE_ID_RE,
  findOpencode,
  splitOpencode,
  parseOpencodeModels,
  parseOpencodeStatus,
  opencodeConfig,
  renderOpencodeEvents,
  finalOpencodeText,
  opencodeEngine
} = await import("../dist/engines/opencode.js");

// mergeEnv carry-over from Task 1
assert.equal(mergeEnv(undefined, undefined), undefined);
assert.deepEqual(mergeEnv({ A: "1", B: "req" }, { B: "built", C: "2" }), { A: "1", B: "built", C: "2" });
assert.deepEqual(mergeEnv({ A: "1" }, undefined), { A: "1" });
assert.deepEqual(mergeEnv(undefined, { B: "2" }), { B: "2" });

// Identity, registry order, and splitting
assert.deepEqual(listEngines().map(e => e.id), ["claude", "agy", "codex", "opencode"]);
const oc = getEngine("opencode");
assert.ok(oc, "opencode engine must be registered");
assert.equal(oc, opencodeEngine);
assert.equal(oc.id, "opencode");
assert.equal(oc.label, "OpenCode");
assert.equal(oc.installHint, "npm i -g @opencode/cli");
assert.deepEqual(oc.efforts, ["low", "medium", "high", "xhigh", "max"]);
assert.equal(oc.effortSep, "#");
assert.equal(oc.canManage, true);
assert.equal(oc.mcp, true);
assert.deepEqual(oc.permissions, ["edits", "full"]);
assert.equal(oc.managerCommands, "enforced");
assert.equal(oc.figma, false);
assert.equal("defaults" in oc, false);
assert.equal(oc.defaults, undefined);
assert.equal(oc.managerNote, "OpenCode komut kuralları komutun başına bakar; yönlendirme (>) gibi ekleri engellemez.");
assert.deepEqual(oc.loginCommand(), ["auth", "login"]);

assert.deepEqual(splitOpencode("openrouter/~anthropic/claude-opus-latest#high"), {
  model: "openrouter/~anthropic/claude-opus-latest",
  effort: "high"
});
assert.deepEqual(splitOpencode("opencode/big-pickle"), { model: "opencode/big-pickle" });
assert.equal(oc.join("opencode/big-pickle", "high"), "opencode/big-pickle#high");
assert.equal(oc.join("opencode/big-pickle"), "opencode/big-pickle");
assert.deepEqual(parseQualified("opencode:openrouter/google/gemma-4-31b-it:free#low"), {
  engine: "opencode",
  model: "openrouter/google/gemma-4-31b-it:free#low"
});

// findOpencode resolution order
const has = (...ps: string[]) => (p: string) => ps.includes(p);
const appDataExe = "C:\\R\\npm\\node_modules\\@opencode\\cli\\bin\\opencode.exe";
assert.equal(findOpencode({ OPENCODE_PATH: "X:\\oc.exe", APPDATA: "C:\\R", PATH: "C:\\bin" }, has(appDataExe)), "X:\\oc.exe");
assert.equal(findOpencode({ APPDATA: "C:\\R", PATH: "C:\\bin" }, has(appDataExe, "C:\\bin\\opencode.exe")), appDataExe);
assert.equal(
  findOpencode(
    { APPDATA: "C:\\R", Path: '"C:\\shim";;rel\\dir;C:\\bin' },
    has("C:\\shim\\opencode.cmd", "C:\\shim\\node_modules\\@opencode\\cli\\bin\\opencode.exe", "C:\\bin\\opencode.exe", "rel\\dir\\opencode.exe")
  ),
  "C:\\bin\\opencode.exe"
);
assert.equal(
  findOpencode(
    { APPDATA: "C:\\R", PATH: "C:\\npm" },
    has("C:\\npm\\opencode.cmd", "C:\\npm\\node_modules\\@opencode\\cli\\bin\\opencode.exe")
  ),
  "C:\\npm\\node_modules\\@opencode\\cli\\bin\\opencode.exe"
);
assert.equal(findOpencode({ APPDATA: "C:\\R", PATH: "C:\\npm" }, has("C:\\npm\\opencode.cmd")), "opencode");
assert.equal(findOpencode({ APPDATA: "C:\\R", PATH: "C:\\bin" }, () => false), "opencode");

const prevOc = process.env.OPENCODE_PATH;
try {
  process.env.OPENCODE_PATH = "C:\\fake\\opencode.exe";
  assert.equal(oc.exe(), "C:\\fake\\opencode.exe");
} finally {
  if (prevOc === undefined) delete process.env.OPENCODE_PATH; else process.env.OPENCODE_PATH = prevOc;
}

// validModel and OPENCODE_ID_RE
assert.equal(OPENCODE_ID_RE.source, "^[A-Za-z0-9._~:-]+(\\/[A-Za-z0-9._~:-]+)+$");
const known = [{ id: "opencode/big-pickle", name: "opencode/big-pickle" }];
assert.equal(oc.validModel("opencode/big-pickle#max", known), true);
assert.equal(oc.validModel("opencode/big-pickle#ultra", known), false);
assert.equal(oc.validModel("big-pickle", known), false);
assert.equal(oc.validModel("opencode/other", known), false);
assert.equal(oc.validModel("opencode/big-pickle#", known), false);
assert.equal(oc.validModel("opencode/big-pickle#high#max", known), false);
assert.equal(oc.validModel("google/gemini-4-neon", []), true);
assert.equal(oc.validModel("openrouter/google/gemma-4-31b-it:free#low", []), true);
assert.equal(oc.validModel(`p/${"x".repeat(160)}`, []), false);

// Model list and status
assert.deepEqual(
  parseOpencodeModels("opencode/big-pickle\r\nbad line\n\nopenrouter/~x/y\n"),
  [
    { id: "opencode/big-pickle", name: "opencode/big-pickle" },
    { id: "openrouter/~x/y", name: "openrouter/~x/y" }
  ]
);
assert.deepEqual(parseOpencodeModels(`big-pickle\np/${"x".repeat(160)}\nok/m\n`), [{ id: "ok/m", name: "ok/m" }]);
assert.deepEqual(parseOpencodeStatus(null, "", "ENOENT"), { state: "missing" });
assert.deepEqual(parseOpencodeStatus(0, "opencode/big-pickle\n"), { state: "ready" });
assert.deepEqual(parseOpencodeStatus(0, ""), { state: "logged-out" });
assert.deepEqual(parseOpencodeStatus(1, "opencode/big-pickle\n"), { state: "logged-out" });

// Missing exe status() and models() do not spawn
const missingPath = path.join(os.tmpdir(), `no-such-opencode-${process.pid}`, "opencode.exe");
const prevOc2 = process.env.OPENCODE_PATH;
try {
  process.env.OPENCODE_PATH = missingPath;
  assert.deepEqual(await oc.status(), { state: "missing" });
  assert.deepEqual(await oc.models(), []);
} finally {
  if (prevOc2 === undefined) delete process.env.OPENCODE_PATH; else process.env.OPENCODE_PATH = prevOc2;
}

// buildArgs: worker (edits)
const wEdits = oc.buildArgs({
  kind: "worker", model: "opencode/big-pickle#high", prompt: "Fix bug", cwd: "C:\\w", permission: "edits", addDirs: []
});
assert.deepEqual(wEdits.args.slice(0, 7), ["run", "--standalone", "--format", "json", "-m", "opencode/big-pickle#high", "--auto"]);
assert.deepEqual(wEdits.args, ["run", "--standalone", "--format", "json", "-m", "opencode/big-pickle#high", "--auto"]);
assert.equal(wEdits.stdin, "Fix bug");
assert.ok(wEdits.env?.OPENCODE_CONFIG_CONTENT);
assert.deepEqual(JSON.parse(wEdits.env.OPENCODE_CONFIG_CONTENT).permission, {
  edit: "allow",
  bash: "deny",
  external_directory: { "*": "deny" },
  webfetch: "deny",
  websearch: "deny",
  question: "deny"
});

// opencodeConfig: edits worker with two addDirs (including backslashes and trailing backslash)
const wEditsDirs = opencodeConfig({
  kind: "worker",
  model: "opencode/big-pickle",
  prompt: "Work",
  cwd: "C:\\w",
  permission: "edits",
  addDirs: ["C:\\proj\\main", "D:\\bridges\\api\\"]
});
assert.deepEqual(wEditsDirs, {
  permission: {
    edit: "allow",
    bash: "deny",
    external_directory: {
      "*": "deny",
      "C:/proj/main": "allow",
      "C:/proj/main/**": "allow",
      "D:/bridges/api": "allow",
      "D:/bridges/api/**": "allow"
    },
    webfetch: "deny",
    websearch: "deny",
    question: "deny"
  }
});

// buildArgs: worker (sandbox behaves like edits)
const wSbx = oc.buildArgs({
  kind: "worker", model: "opencode/big-pickle", prompt: "Work", cwd: "C:\\w", permission: "sandbox", addDirs: []
});
assert.deepEqual(JSON.parse(wSbx.env!.OPENCODE_CONFIG_CONTENT!).permission, {
  edit: "allow",
  bash: "deny",
  external_directory: { "*": "deny" },
  webfetch: "deny",
  websearch: "deny",
  question: "deny"
});

// buildArgs: worker (full — no external_directory, no webfetch/websearch, still denies question)
const wFull = oc.buildArgs({
  kind: "worker", model: "opencode/big-pickle", prompt: "Work", cwd: "C:\\w", permission: "full", addDirs: ["C:\\extra\\dir\\"]
});
const wFullCfg = JSON.parse(wFull.env!.OPENCODE_CONFIG_CONTENT!);
assert.deepEqual(wFullCfg, { permission: { edit: "allow", bash: "allow", question: "deny" } });
assert.equal("external_directory" in wFullCfg.permission, false);
assert.equal("webfetch" in wFullCfg.permission, false);
assert.equal("websearch" in wFullCfg.permission, false);

// buildArgs: worker with ctx7 (without and with CONTEXT7_API_KEY)
const prevCtx7Key = process.env.CONTEXT7_API_KEY;
try {
  delete process.env.CONTEXT7_API_KEY;
  const wCtx7NoKey = oc.buildArgs({
    kind: "worker", model: "opencode/big-pickle", prompt: "Docs", cwd: "C:\\w", permission: "edits", addDirs: [],
    ctx7: { claudeConfig: "C:\\c7.json", agySettings: "C:\\c7-agy.json" }
  });
  const ctx7NoKeyEntry = JSON.parse(wCtx7NoKey.env!.OPENCODE_CONFIG_CONTENT!).mcp.context7;
  assert.deepEqual(ctx7NoKeyEntry, { type: "remote", url: CONTEXT7_URL });
  assert.equal("headers" in ctx7NoKeyEntry, false);

  process.env.CONTEXT7_API_KEY = "test-c7-token";
  const wCtx7WithKey = oc.buildArgs({
    kind: "worker", model: "opencode/big-pickle", prompt: "Docs", cwd: "C:\\w", permission: "edits", addDirs: [],
    ctx7: { claudeConfig: "C:\\c7.json", agySettings: "C:\\c7-agy.json" }
  });
  assert.deepEqual(JSON.parse(wCtx7WithKey.env!.OPENCODE_CONFIG_CONTENT!).mcp.context7, {
    type: "remote",
    url: CONTEXT7_URL,
    headers: { Authorization: "Bearer test-c7-token" }
  });
} finally {
  if (prevCtx7Key === undefined) delete process.env.CONTEXT7_API_KEY; else process.env.CONTEXT7_API_KEY = prevCtx7Key;
}

// buildArgs: manager with managerCommands + addDirs + local and remote MCP servers
const mgrReq = {
  kind: "manager" as const,
  model: "opencode/big-pickle#medium",
  prompt: "Plan project",
  cwd: "C:\\w",
  permission: "edits" as const,
  addDirs: ["C:\\proj\\main", "D:\\worktrees\\"],
  managerCommands: ["git", "npm"],
  mcp: {
    servers: {
      collab: { command: "C:\\node\\node.exe", args: ["C:\\app\\dist\\index.js"], env: { ROLE: "manager", COLLAB_DIR: "C:\\d" } },
      context7: { type: "http" as const, url: CONTEXT7_URL, headers: { Authorization: "Bearer test-token" } },
      plain: { type: "http" as const, url: "https://example.com/mcp" }
    },
    allowTools: ["mcp__collab"]
  }
};
const mgrBuilt = oc.buildArgs(mgrReq);
const mgrCfg = JSON.parse(mgrBuilt.env!.OPENCODE_CONFIG_CONTENT!);
assert.deepEqual(mgrCfg, opencodeConfig(mgrReq));
assert.deepEqual(mgrCfg.permission, {
  edit: "allow",
  bash: { "*": "deny", git: "allow", "git *": "allow", npm: "allow", "npm *": "allow" },
  external_directory: {
    "*": "deny",
    "C:/proj/main": "allow",
    "C:/proj/main/**": "allow",
    "D:/worktrees": "allow",
    "D:/worktrees/**": "allow"
  },
  question: "deny"
});
assert.equal("webfetch" in mgrCfg.permission, false);
assert.equal("websearch" in mgrCfg.permission, false);
assert.deepEqual(mgrCfg.mcp.collab, {
  type: "local",
  command: ["C:\\node\\node.exe", "C:\\app\\dist\\index.js"],
  environment: { ROLE: "manager", COLLAB_DIR: "C:\\d" }
});
assert.deepEqual(mgrCfg.mcp.context7, {
  type: "remote",
  url: CONTEXT7_URL,
  headers: { Authorization: "Bearer test-token" }
});
assert.deepEqual(mgrCfg.mcp.plain, { type: "remote", url: "https://example.com/mcp" });
assert.equal("headers" in mgrCfg.mcp.plain, false);

// opencodeConfig: manager readDirs are reachable but not editable (skills library in chat)
const mgrRead = opencodeConfig({ ...mgrReq, readDirs: ["C:\\Users\\u\\.collab-workspace\\skills\\"] });
assert.deepEqual((mgrRead.permission as Record<string, unknown>).edit, {
  "*": "allow",
  "C:/Users/u/.collab-workspace/skills": "deny",
  "C:/Users/u/.collab-workspace/skills/**": "deny"
});
assert.deepEqual((mgrRead.permission as Record<string, unknown>).external_directory, {
  "*": "deny",
  "C:/proj/main": "allow",
  "C:/proj/main/**": "allow",
  "D:/worktrees": "allow",
  "D:/worktrees/**": "allow",
  "C:/Users/u/.collab-workspace/skills": "allow",
  "C:/Users/u/.collab-workspace/skills/**": "allow"
});

// buildArgs: interview
const schema = '{"type":"object","properties":{"kind":{"type":"string"}}}';
const ivBuilt = oc.buildArgs({
  kind: "interview",
  model: "opencode/big-pickle",
  prompt: "Ask questions",
  cwd: "C:\\w",
  permission: "full",
  addDirs: [],
  schema
});
const ivCfg = JSON.parse(ivBuilt.env!.OPENCODE_CONFIG_CONTENT!);
assert.deepEqual(ivCfg.permission, { "*": "deny" });
assert.equal("mcp" in ivCfg, false);
assert.equal(
  ivBuilt.stdin,
  `Ask questions\n\nReturn ONLY one JSON object that matches this JSON schema, with no prose and no code fences:\n${schema}`
);

// Long prompt always via stdin, never in argv
const longPrompt = "P".repeat(40_000);
const longBuilt = oc.buildArgs({
  kind: "worker", model: "opencode/big-pickle", prompt: longPrompt, cwd: "C:\\w", permission: "edits", addDirs: []
});
assert.equal(longBuilt.stdin, longPrompt);
assert.ok(!longBuilt.args.some(a => a.includes("PPPP")));

// Event stream rendering
const sampleStream = [
  JSON.stringify({ type: "step_start", timestamp: 1, sessionID: "ses_1", part: { type: "step-start" } }),
  JSON.stringify({ type: "text", timestamp: 2, sessionID: "ses_1", part: { type: "text", text: "Merhaba", time: { start: 1, end: 2 } } }),
  JSON.stringify({
    type: "tool_use", timestamp: 3, sessionID: "ses_1",
    part: { type: "tool", tool: "shell", state: { status: "completed", input: { command: "git status" }, output: "clean\n" } }
  }),
  JSON.stringify({ type: "step_finish", timestamp: 4, sessionID: "ses_1", part: { type: "step-finish", reason: "stop", cost: 0, tokens: {} } }),
  JSON.stringify({ type: "error", timestamp: 5, sessionID: "ses_1", error: { type: "provider.no-route", message: "Variant unavailable for x: bogus" } })
].join("\n");

const rendered = renderOpencodeEvents(sampleStream);
assert.ok(rendered.includes("Merhaba"), `expected "Merhaba" in ${JSON.stringify(rendered)}`);
assert.ok(rendered.includes("→ shell git status"), `expected "→ shell git status" in ${JSON.stringify(rendered)}`);
assert.ok(rendered.includes("Hata: Variant unavailable for x: bogus"), `expected error in ${JSON.stringify(rendered)}`);
assert.ok(!rendered.includes("step_start"), `must not contain step_start: ${JSON.stringify(rendered)}`);
assert.ok(!rendered.split(/\r?\n/).some(l => l.startsWith("{")), `no line may start with "{": ${JSON.stringify(rendered)}`);

// renderOpencodeEvents tolerates cut first line, plain stderr text, execute MCP tool, tool error, and trailing partial JSON
const messyStream = [
  '","part":{"type":"text","text":"cut-prefix"}}',
  "stderr warning: slow connection",
  JSON.stringify({ type: "text", part: { type: "text", text: "Devam" } }),
  JSON.stringify({ type: "tool_use", part: { type: "tool", tool: "execute", state: { status: "completed", input: { code: "collab_status()" } } } }),
  JSON.stringify({ type: "tool_use", part: { type: "tool", tool: "shell", state: { status: "error", input: { command: "rm -rf /" }, error: "denied" } } }),
  '{"type":"text","part":{"text":"incomp'
].join("\n");
const renderedMessy = renderOpencodeEvents(messyStream);
assert.ok(!renderedMessy.includes("cut-prefix"), "cut first fragment must be skipped");
assert.ok(renderedMessy.includes("stderr warning: slow connection"), "plain non-JSON lines must be kept");
assert.ok(renderedMessy.includes("Devam"));
assert.ok(renderedMessy.includes("→ execute collab_status()"));
assert.ok(renderedMessy.includes("→ shell rm -rf /"));
assert.ok(!renderedMessy.split(/\r?\n/).some(l => l.startsWith("{")));

// finalOpencodeText: last step's text parts joined; null when no text
const twoSteps = [
  JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
  JSON.stringify({ type: "text", part: { type: "text", text: "İlk adım" } }),
  JSON.stringify({ type: "step_finish", part: { type: "step-finish", reason: "tool-calls" } }),
  JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
  JSON.stringify({ type: "text", part: { type: "text", text: "Son " } }),
  JSON.stringify({ type: "text", part: { type: "text", text: "metin" } }),
  JSON.stringify({ type: "step_finish", part: { type: "step-finish", reason: "stop" } })
].join("\n");
assert.equal(finalOpencodeText(twoSteps), "Son metin");
assert.equal(finalOpencodeText(JSON.stringify({ type: "step_start" }) + "\n" + JSON.stringify({ type: "step_finish" })), null);
assert.equal(finalOpencodeText(""), null);

// run() with fake node executable (never spawns real opencode)
const waitClose = (child: { once(ev: "close", fn: (code: number | null) => void): unknown }) =>
  new Promise<number | null>(resolve => child.once("close", resolve));

const tmp = mkdtempSync(path.join(os.tmpdir(), "opencode-smoke-"));
try {
  const fakeScript = path.join(tmp, "fake-opencode.mjs");
  const envCapture = path.join(tmp, "captured.json");
  writeFileSync(fakeScript, [
    'import fs from "node:fs";',
    'let stdin = "";',
    'process.stdin.setEncoding("utf8");',
    'process.stdin.on("data", c => { stdin += c; });',
    'process.stdin.on("end", () => {',
    `  fs.writeFileSync(${JSON.stringify(envCapture)}, JSON.stringify({ cfg: process.env.OPENCODE_CONFIG_CONTENT, extra: process.env.X_REQ, stdin }), "utf8");`,
    '  process.stdout.write(JSON.stringify({ type: "step_start", part: { type: "step-start" } }) + "\\n");',
    '  process.stdout.write(JSON.stringify({ type: "tool_use", part: { type: "tool", tool: "shell", state: { status: "completed", input: { command: "git status" } } } }) + "\\n");',
    '  process.stdout.write(JSON.stringify({ type: "text", part: { type: "text", text: "İşlem bitti" } }) + "\\n");',
    '});'
  ].join("\n"), "utf8");

  const fakeOc = {
    ...oc,
    exe: () => process.execPath,
    buildArgs: (req: Parameters<typeof oc.buildArgs>[0]) => {
      const built = oc.buildArgs(req);
      return { ...built, args: [fakeScript, ...built.args] };
    }
  };

  const run = fakeOc.run({
    kind: "worker",
    model: "opencode/big-pickle#high",
    prompt: "HELLO-OC",
    cwd: tmp,
    permission: "edits",
    addDirs: [],
    env: { X_REQ: "from-req" }
  });
  assert.equal(await waitClose(run.child), 0);
  const live = run.read();
  assert.ok(live.includes("→ shell git status"), `read() must render events: ${JSON.stringify(live)}`);
  assert.ok(live.includes("İşlem bitti"), `read() must include text: ${JSON.stringify(live)}`);
  assert.ok(!live.split(/\r?\n/).some(l => l.startsWith("{")));
  assert.equal(await run.result(), "İşlem bitti");

  const captured = JSON.parse(readFileSync(envCapture, "utf8")) as { cfg: string; extra: string; stdin: string };
  assert.equal(captured.stdin, "HELLO-OC");
  assert.equal(captured.extra, "from-req");
  assert.deepEqual(JSON.parse(captured.cfg), {
    permission: {
      edit: "allow",
      bash: "deny",
      external_directory: { "*": "deny" },
      webfetch: "deny",
      websearch: "deny",
      question: "deny"
    }
  });

  // Fallback when stdout has no text event: result() falls back to read()
  const errScript = path.join(tmp, "fake-opencode-err.mjs");
  writeFileSync(errScript, [
    'process.stdout.write(JSON.stringify({ type: "error", error: { message: "bad variant" } }) + "\\n");',
    'process.exit(1);'
  ].join("\n"), "utf8");
  const fakeOcErr = {
    ...oc,
    exe: () => process.execPath,
    buildArgs: (req: Parameters<typeof oc.buildArgs>[0]) => ({ ...oc.buildArgs(req), args: [errScript] })
  };
  const errRun = fakeOcErr.run({ kind: "worker", model: "opencode/big-pickle", prompt: "x", cwd: tmp, permission: "edits", addDirs: [] });
  assert.equal(await waitClose(errRun.child), 1);
  assert.equal(await errRun.result(), "Hata: bad variant");

  // Long run exceeding 300 KB stdout cap: result() tracks final step text while streaming
  const longScript = path.join(tmp, "fake-opencode-long.mjs");
  writeFileSync(longScript, [
    'process.stdout.write(JSON.stringify({ type: "step_start", part: { type: "step-start" } }) + "\\n");',
    'process.stdout.write(JSON.stringify({ type: "text", part: { type: "text", text: "EARLY-STEP" } }) + "\\n");',
    'process.stdout.write(JSON.stringify({ type: "step_finish", part: { type: "step-finish", reason: "tool-calls" } }) + "\\n");',
    'const big = "X".repeat(10_240);',
    'for (let i = 0; i < 40; i++) {',
    '  process.stdout.write(JSON.stringify({ type: "tool_use", part: { type: "tool", tool: "shell", state: { status: "completed", input: { command: `cat f${i}` }, output: big } } }) + "\\n");',
    '}',
    'process.stdout.write(JSON.stringify({ type: "step_start", part: { type: "step-start" } }) + "\\n");',
    'process.stdout.write(JSON.stringify({ type: "text", part: { type: "text", text: "FINAL-ANSWER" } }) + "\\n");',
    'process.stdout.write(JSON.stringify({ type: "step_finish", part: { type: "step-finish", reason: "stop" } }) + "\\n");'
  ].join("\n"), "utf8");
  const fakeOcLong = {
    ...oc,
    exe: () => process.execPath,
    buildArgs: (req: Parameters<typeof oc.buildArgs>[0]) => ({ ...oc.buildArgs(req), args: [longScript] })
  };
  const longRun = fakeOcLong.run({ kind: "manager", model: "opencode/big-pickle", prompt: "Plan", cwd: tmp, permission: "edits", addDirs: [] });
  assert.equal(await waitClose(longRun.child), 0);
  assert.equal(await longRun.result(), "FINAL-ANSWER");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.error("OpenCode engine smoke passed");
