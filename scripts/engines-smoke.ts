/**
 * Engine adapter smoke tests and golden CLI-arg capture.
 *  - Capture (against unchanged engineArgs): npx tsx scripts/engines-smoke.ts --capture
 *  - Verify (also imported by scripts/smoke.ts): npx tsx scripts/engines-smoke.ts
 */
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GOLDEN_PATH = fileURLToPath(new URL("./fixtures/engine-args-golden.json", import.meta.url));
const FIGMA_TOOLS = "mcp__plugin_design_figma";

interface GoldenInput {
  engine: "agy" | "claude";
  model: string;
  prompt: string;
  permission: "edits" | "sandbox" | "full";
  manager?: { mcpConfig: string; addDirs: string[]; commands: string[]; context7?: boolean; figma?: boolean };
  addDirs?: string[];
  ctx7?: { claudeConfig: string; agySettings: string };
  agySettings?: string;
  interview?: { schema: string };
}

interface GoldenCase {
  name: string;
  input: GoldenInput;
  output: { args: string[]; stdin?: string };
}

function buildMatrix(): { name: string; input: GoldenInput }[] {
  const cases: { name: string; input: GoldenInput }[] = [];
  const engines: { engine: "agy" | "claude"; model: string }[] = [
    { engine: "claude", model: "sonnet" },
    { engine: "claude", model: "opus-high" },
    { engine: "agy", model: "gemini-4-neon-high" }
  ];
  const permissions: ("edits" | "sandbox" | "full")[] = ["edits", "sandbox", "full"];
  const variants: { tag: string; extra: Partial<GoldenInput> }[] = [
    { tag: "plain", extra: {} },
    { tag: "addDirs", extra: { addDirs: ["D:\\a", "D:\\b"] } },
    { tag: "ctx7", extra: { ctx7: { claudeConfig: "C:\\c7.json", agySettings: "C:\\c7-agy.json" } } },
    { tag: "agySettings", extra: { agySettings: "X:\\s.json" } }
  ];

  for (const e of engines) {
    for (const permission of permissions) {
      for (const v of variants) {
        cases.push({
          name: `worker/${e.engine}/${e.model}/${permission}/${v.tag}`,
          input: { engine: e.engine, model: e.model, prompt: "PROMPT", permission, ...v.extra }
        });
      }
    }
  }

  for (const context7 of [false, true]) {
    for (const figma of [false, true]) {
      cases.push({
        name: `manager/claude/sonnet/ctx7-${context7 ? "on" : "off"}/figma-${figma ? "on" : "off"}`,
        input: {
          engine: "claude",
          model: "sonnet",
          prompt: "MANAGER-PROMPT",
          permission: "edits",
          manager: { mcpConfig: "M:\\m.json", addDirs: ["D:\\a", "D:\\b"], commands: ["git", "npm"], context7, figma }
        }
      });
    }
  }

  cases.push({
    name: "manager/claude/opus-high/minimal",
    input: {
      engine: "claude",
      model: "opus-high",
      prompt: "MANAGER-PROMPT",
      permission: "edits",
      manager: { mcpConfig: "M:\\m.json", addDirs: [], commands: [], context7: false, figma: false }
    }
  });

  cases.push({
    name: "manager/claude/opus-high/all-on",
    input: {
      engine: "claude",
      model: "opus-high",
      prompt: "MANAGER-PROMPT",
      permission: "edits",
      manager: { mcpConfig: "M:\\m.json", addDirs: ["D:\\a", "D:\\b"], commands: ["git", "npm"], context7: true, figma: true }
    }
  });

  for (const model of ["sonnet", "opus-high"]) {
    cases.push({
      name: `interview/claude/${model}`,
      input: {
        engine: "claude",
        model,
        prompt: "INTERVIEW-PROMPT",
        permission: "edits",
        interview: { schema: "{}" }
      }
    });
  }

  return cases;
}

function toRunRequest(input: GoldenInput) {
  if (input.interview) {
    return {
      kind: "interview" as const,
      model: input.model,
      prompt: input.prompt,
      cwd: "",
      permission: input.permission,
      addDirs: [] as string[],
      schema: input.interview.schema
    };
  }
  if (input.manager) {
    return {
      kind: "manager" as const,
      model: input.model,
      prompt: input.prompt,
      cwd: "",
      permission: input.permission,
      addDirs: input.manager.addDirs,
      mcp: {
        configFile: input.manager.mcpConfig,
        servers: {},
        allowTools: [
          "mcp__collab",
          ...(input.manager.context7 ? ["mcp__context7"] : []),
          ...(input.manager.figma ? [FIGMA_TOOLS] : [])
        ]
      },
      managerCommands: input.manager.commands
    };
  }
  return {
    kind: "worker" as const,
    model: input.model,
    prompt: input.prompt,
    cwd: "",
    permission: input.permission,
    addDirs: input.addDirs ?? [],
    ...(input.ctx7 ? { ctx7: input.ctx7 } : {}),
    ...(input.agySettings ? { agySettings: input.agySettings } : {})
  };
}

if (process.argv.includes("--capture")) {
  const { engineArgs } = await import("../dist/dispatcher.js");
  const golden: GoldenCase[] = buildMatrix().map(({ name, input }) => ({
    name,
    input,
    output: engineArgs(
      { engine: input.engine, model: input.model },
      input.prompt,
      input.permission,
      input.manager,
      input.addDirs ?? [],
      input.ctx7,
      input.agySettings,
      input.interview
    )
  }));
  mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
  writeFileSync(GOLDEN_PATH, JSON.stringify(golden, null, 2) + "\n", "utf8");
  console.error(`Captured ${golden.length} golden cases to ${GOLDEN_PATH}`);
} else {
  const { getEngine, listEngines, setEnginesForTest, RUN_TIMEOUT_S } = await import("../dist/engines/index.js");
  const typesMod = await import("../dist/engines/types.js");
  const agyMod = await import("../dist/engines/agy.js");
  assert.equal(RUN_TIMEOUT_S, 900);
  assert.equal((typesMod as Record<string, unknown>).RUN_TIMEOUT_S, 900, "RUN_TIMEOUT_S must live in engines/types.ts");
  assert.equal("RUN_TIMEOUT_S" in agyMod, false, "RUN_TIMEOUT_S must not be exported from agy.ts");
  const { engineArgs } = await import("../dist/dispatcher.js");
  const golden: GoldenCase[] = JSON.parse(readFileSync(GOLDEN_PATH, "utf8"));
  assert.ok(golden.length >= 30, `expected >= 30 golden cases, got ${golden.length}`);

  for (const c of golden) {
    const adapter = getEngine(c.input.engine);
    assert.ok(adapter, `missing engine adapter: ${c.input.engine}`);
    const built = adapter.buildArgs(toRunRequest(c.input));
    const out = built.stdin !== undefined ? { args: built.args, stdin: built.stdin } : { args: built.args };
    assert.deepEqual(out, c.output, `buildArgs golden mismatch for ${c.name}`);

    const delegated = engineArgs(
      { engine: c.input.engine, model: c.input.model },
      c.input.prompt,
      c.input.permission,
      c.input.manager,
      c.input.addDirs ?? [],
      c.input.ctx7,
      c.input.agySettings,
      c.input.interview
    );
    assert.deepEqual(delegated, c.output, `engineArgs golden mismatch for ${c.name}`);
  }

  const claude = getEngine("claude")!;
  const agy = getEngine("agy")!;
  const codex = getEngine("codex")!;

  // EngineInfo metadata
  assert.equal(claude.label, "Claude Code");
  assert.deepEqual(claude.efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(claude.effortSep, "-");
  assert.equal(claude.canManage, true);
  assert.equal(claude.managerCommands, "enforced");
  assert.equal(claude.figma, true);
  assert.equal(claude.mcp, true);
  assert.deepEqual(claude.permissions, ["edits", "full"]);
  assert.equal(claude.installHint, "https://claude.com/claude-code");

  assert.equal(agy.label, "Antigravity");
  assert.deepEqual(agy.efforts, []);
  assert.equal(agy.effortSep, null);
  assert.equal(agy.canManage, true);
  assert.equal(agy.managerCommands, "sandboxed");
  assert.equal(agy.figma, false);
  assert.equal(agy.mcp, true);
  assert.deepEqual(agy.permissions, ["edits", "sandbox", "full"]);
  assert.equal(agy.installHint, "Antigravity'yi kurun: https://antigravity.google");

  assert.equal(codex.managerCommands, "sandboxed");
  assert.equal(codex.figma, false);

  // I3: per-level and manager default models (the values main used); an engine may declare none
  assert.deepEqual(claude.defaults, {
    levels: { 1: "haiku-low", 2: "haiku-medium", 3: "sonnet-medium", 4: "sonnet-high", 5: "opus-high", 6: "opus-xhigh" },
    manager: "sonnet"
  });
  assert.deepEqual(agy.defaults?.levels, {
    1: "gemini-4-hydrogen-low", 2: "gemini-4-hydrogen-medium", 3: "gemini-4-hydrogen-high",
    4: "gemini-4-neon-high", 5: "gemini-4-neon-xhigh", 6: "gemini-4-neon-xhigh"
  });
  assert.deepEqual(agy.defaults, {
    levels: {
      1: "gemini-4-hydrogen-low", 2: "gemini-4-hydrogen-medium", 3: "gemini-4-hydrogen-high",
      4: "gemini-4-neon-high", 5: "gemini-4-neon-xhigh", 6: "gemini-4-neon-xhigh"
    }
  });
  assert.equal(codex.defaults, undefined);

  // exe() honors env overrides
  const prevClaude = process.env.CLAUDE_PATH;
  const prevAgy = process.env.AGY_PATH;
  try {
    process.env.CLAUDE_PATH = "C:\\fake\\claude.exe";
    process.env.AGY_PATH = "C:\\fake\\agy.exe";
    assert.equal(claude.exe(), "C:\\fake\\claude.exe");
    assert.equal(agy.exe(), "C:\\fake\\agy.exe");
  } finally {
    if (prevClaude === undefined) delete process.env.CLAUDE_PATH; else process.env.CLAUDE_PATH = prevClaude;
    if (prevAgy === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = prevAgy;
  }

  // split / join / registry
  assert.deepEqual(claude.split("opus-high"), { model: "opus", effort: "high" });
  assert.deepEqual(claude.split("sonnet"), { model: "sonnet" });
  assert.equal(claude.join("opus", "xhigh"), "opus-xhigh");
  assert.equal(claude.join("sonnet"), "sonnet");
  assert.deepEqual(agy.split("gemini-4-neon-high"), { model: "gemini-4-neon-high" }); // agy: no effort split
  assert.equal(agy.join("gemini-4-neon-high"), "gemini-4-neon-high");
  assert.equal(agy.join("gemini-4-neon-high", "high"), "gemini-4-neon-high");
  assert.equal(getEngine("nope"), undefined);
  assert.ok(listEngines().every(e => /^[a-z0-9-]+$/.test(e.id)));

  // validModel
  assert.equal(claude.validModel("opus-high", []), true);
  assert.equal(claude.validModel("sonnet", []), true);
  assert.equal(claude.validModel("opus-ultra", []), false);
  assert.equal(agy.validModel("gemini-4-neon-high", []), true);
  assert.equal(agy.validModel("gemini-4-neon-high", [{ id: "other", name: "Other" }]), false);
  assert.equal(agy.validModel("gemini-4-neon-high", [{ id: "gemini-4-neon-high", name: "Neon" }]), true);
  assert.equal(agy.validModel("bad id", []), false);

  // models() for claude (static list, no process spawned); agy.models is wired to refreshModels
  const claudeModels = await claude.models();
  assert.ok(claudeModels.some(m => m.id === "sonnet") && claudeModels.some(m => m.id === "opus-high"));
  assert.equal(typeof agy.models, "function");

  // login commands (args after the exe; [] opens the tool itself)
  assert.deepEqual(claude.loginCommand(), ["auth", "login"]);
  assert.deepEqual(agy.loginCommand(), []);

  // setEnginesForTest override and restore
  const origCount = listEngines().length;
  try {
    setEnginesForTest([claude]);
    assert.equal(listEngines().length, 1);
    assert.equal(getEngine("agy"), undefined);
  } finally {
    setEnginesForTest(null);
  }
  assert.equal(listEngines().length, origCount);
  assert.ok(getEngine("agy"));

  // model routing via the engine registry
  const { parseQualified, validModel, allQualified, resolveRoute, knownModels } = await import("../dist/models.js");
  assert.deepEqual(parseQualified("agy:gemini-4-neon-high"), { engine: "agy", model: "gemini-4-neon-high" });
  assert.deepEqual(parseQualified("claude:opus-high"), { engine: "claude", model: "opus-high" });
  assert.equal(parseQualified("ghost:x"), null);                            // unregistered engine
  assert.deepEqual(parseQualified("claude:a:b"), { engine: "claude", model: "a:b" }); // split at the first ':'
  assert.equal(parseQualified("weird"), null);
  assert.equal(parseQualified(undefined), null);
  assert.equal(parseQualified("claude:"), null);
  assert.equal(parseQualified(":sonnet"), null);

  const known = { agy: [{ id: "gemini-4-neon-high", name: "N" }], claude: [] };
  // unknown engine in a team slot falls back to level 3, then the built-in default
  const s = { team: { "4": { engine: "ghost", model: "x" }, "3": { engine: "claude", model: "sonnet" } } } as never;
  assert.equal(resolveRoute({ level: 4 }, s, known).engine, "claude");
  assert.equal(resolveRoute({ level: 4, model: "claude:opus-high" }, s, known).model, "opus-high");
  const sAllBad = { team: { "4": { engine: "ghost", model: "x" }, "3": { engine: "ghost", model: "y" } } } as never;
  const fallback = resolveRoute({ level: 4 }, sAllBad, known);
  assert.equal(fallback.engine, "agy");
  assert.equal(fallback.model, "gemini-4-hydrogen-high");

  // validModel delegates to the registered engine adapter, which owns its id format
  assert.equal(validModel("claude", "opus-high", known), true);
  assert.equal(validModel("claude", "nope", known), false);
  assert.equal(validModel("agy", "gemini-4-neon-high", known), true);
  assert.equal(validModel("agy", "other-id", known), false);
  assert.equal(validModel("agy", "other-id", {}), true);                    // empty agy list keeps accepting any valid id
  assert.equal(validModel("agy", "bad id", {}), false);                     // agy rejects ids outside MODEL_ID_RE
  assert.equal(validModel("codex", "gpt-5.5@high", known), true);            // codex effort suffix uses "@"
  assert.equal(validModel("codex", "bad@model@high", known), false);
  assert.equal(validModel("ghost", "x", known), false);                     // unregistered engine

  // allQualified formats "<id>:<model>" and "<name> (<label>)" across registered engines
  assert.deepEqual(
    allQualified({ agy: [{ id: "gemini-4-neon-high", name: "N" }], claude: [{ id: "sonnet", name: "Claude Sonnet" }] }),
    [
      { id: "claude:sonnet", name: "Claude Sonnet (Claude Code)" },
      { id: "agy:gemini-4-neon-high", name: "N (Antigravity)" }
    ]
  );
  const claudeQual = allQualified({ claude: await claude.models(), agy: [] });
  assert.ok(claudeQual.some(m => m.id === "claude:opus-high" && m.name === "Claude Opus (High) (Claude Code)"));

  // knownModels collects models() from every registered engine; errors become [] (never spawns a real CLI)
  try {
    setEnginesForTest([
      { ...claude, id: "ok-eng", label: "Ok Engine", async models() { return [{ id: "m1", name: "Model One" }]; } },
      { ...agy, id: "bad-eng", label: "Bad Engine", async models() { throw new Error("boom"); } }
    ]);
    const km = await knownModels();
    assert.deepEqual(km, { "ok-eng": [{ id: "m1", name: "Model One" }], "bad-eng": [] });
    assert.deepEqual(parseQualified("ok-eng:m1"), { engine: "ok-eng", model: "m1" });
    assert.deepEqual(allQualified(km), [{ id: "ok-eng:m1", name: "Model One (Ok Engine)" }]);
  } finally {
    setEnginesForTest(null);
  }

  // Task 3: spawnBuilt, runShort, normalizeClaudeInterview, adapter run()/result(), workerLabel, teamTable
  const { spawnBuilt, runShort, OUTPUT_CAP, INTERVIEW_OUT_CAP, SHORT_CAP } = await import("../dist/engines/spawn.js");
  const { normalizeClaudeInterview } = await import("../dist/engines/claude.js");
  const { readManagerJson } = await import("../dist/interview.js");
  const { workerLabel } = await import("../dist/dispatcher.js");
  const { teamTable } = await import("../dist/prompts.js");

  const waitClose = (child: { once(ev: "close", fn: (code: number | null) => void): unknown }) =>
    new Promise<number | null>(resolve => child.once("close", resolve));

  const tmp = mkdtempSync(path.join(os.tmpdir(), "engines-spawn-"));
  try {
    // spawnBuilt: stdin -> stdout capture
    const ping = spawnBuilt(process.execPath, { args: ["-e", "process.stdin.pipe(process.stdout)"], stdin: "PING" }, tmp, true);
    assert.equal(await waitClose(ping.child), 0);
    assert.equal(ping.stdout(), "PING");
    assert.equal(ping.read(), "PING");

    // spawnBuilt: per-run env merges with process.env
    const envScript = path.join(tmp, "env-check.cjs");
    writeFileSync(envScript, 'process.stdout.write(String(process.env.X_TEST ?? ""));\n', "utf8");
    const envProc = spawnBuilt(process.execPath, { args: [envScript] }, tmp, false, false, { X_TEST: "ok" });
    assert.equal(await waitClose(envProc.child), 0);
    assert.ok(envProc.read().includes("ok"), `expected spawnBuilt output to contain "ok", got ${JSON.stringify(envProc.read())}`);

    // spawnBuilt: captureStdout=false keeps stdout() empty while read() captures stdout+stderr
    const noCap = spawnBuilt(process.execPath, { args: ["-e", 'process.stdout.write("OUT:"); process.stderr.write("ERR");'] }, tmp, false);
    assert.equal(await waitClose(noCap.child), 0);
    assert.equal(noCap.stdout(), "");
    assert.ok(noCap.read().includes("OUT:") && noCap.read().includes("ERR"));

    // spawnBuilt: captureStdout=true captures only stdout in stdout() while read() gets stdout+stderr
    const splitPipe = spawnBuilt(process.execPath, { args: ["-e", 'process.stdout.write("ONLY-OUT"); process.stderr.write("ONLY-ERR");'] }, tmp, true);
    assert.equal(await waitClose(splitPipe.child), 0);
    assert.equal(splitPipe.stdout(), "ONLY-OUT");
    assert.ok(splitPipe.read().includes("ONLY-OUT") && splitPipe.read().includes("ONLY-ERR"));

    // spawnBuilt: OUTPUT_CAP tail vs INTERVIEW_OUT_CAP stdout cap
    const big = spawnBuilt(process.execPath, {
      args: ["-e", `process.stdout.write("A".repeat(${OUTPUT_CAP + 5000}) + "Z");`]
    }, tmp, true);
    assert.equal(await waitClose(big.child), 0);
    assert.equal(big.read().length, OUTPUT_CAP);
    assert.ok(big.read().endsWith("Z"));
    assert.equal(big.stdout().length, OUTPUT_CAP + 5001);
    assert.ok(big.stdout().endsWith("Z"));

    const huge = spawnBuilt(process.execPath, {
      args: ["-e", `process.stdout.write("B".repeat(${INTERVIEW_OUT_CAP + 10_000}));`]
    }, tmp, true);
    assert.equal(await waitClose(huge.child), 0);
    assert.equal(huge.stdout().length, INTERVIEW_OUT_CAP);

    // M9: spawnBuilt supports verbatim=true for Windows cmd.exe /d /s /c shims (reused by codex instead of a duplicate spawnCmd)
    if (process.platform === "win32") {
      const { buildCmdLine } = await import("../dist/engines/codex.js");
      const vDir = path.join(tmp, "verb dir (1)");
      mkdirSync(vDir, { recursive: true });
      const vJs = path.join(vDir, "echo.js");
      const vCmd = path.join(vDir, "shim.cmd");
      writeFileSync(vJs, 'let s=""; process.stdin.setEncoding("utf8"); process.stdin.on("data",c=>s+=c); process.stdin.on("end",()=>process.stdout.write(s+":"+process.argv[2]));\n', "utf8");
      writeFileSync(vCmd, `@echo off\r\n"${process.execPath}" "${vJs}" %*\r\n`, "utf8");
      const verbProc = (spawnBuilt as (...a: unknown[]) => ReturnType<typeof spawnBuilt>)(
        process.env.ComSpec ?? "cmd.exe",
        { args: ["/d", "/s", "/c", buildCmdLine(vCmd, ["hello world"])], stdin: "VERBATIM" },
        tmp,
        false,
        true
      );
      assert.equal(await waitClose(verbProc.child), 0, "spawnBuilt verbatim=true must run cmd.exe /d /s /c cleanly");
      assert.equal(verbProc.read(), "VERBATIM:hello world");
    }
    assert.equal(
      readFileSync(new URL("../dist/engines/codex.js", import.meta.url), "utf8").includes("spawnCmd"),
      false,
      "codex must reuse spawnBuilt instead of keeping a duplicate spawnCmd"
    );

    // runShort: default SHORT_CAP truncates both stdout and stderr; larger maxOut returns output whole (no split UTF-8)
    const capBytes = SHORT_CAP + 80_000;
    const shortScript = [
      `process.stdout.write("A".repeat(${capBytes}) + "Z");`,
      `process.stderr.write("E".repeat(${capBytes}) + "W");`
    ].join(" ");
    const capped = await runShort(process.execPath, ["-e", shortScript], 10_000);
    assert.equal(capped.code, 0);
    assert.equal(capped.stdout.length, SHORT_CAP);
    assert.equal(capped.stderr.length, SHORT_CAP);
    const whole = await runShort(process.execPath, ["-e", shortScript], 10_000, false, capBytes + 1024);
    assert.equal(whole.code, 0);
    assert.equal(whole.stdout.length, capBytes + 1);
    assert.ok(whole.stdout.endsWith("Z"));
    assert.equal(whole.stderr.length, capBytes + 1);
    assert.ok(whole.stderr.endsWith("W"));

    const utf8Run = await runShort(process.execPath, [
      "-e",
      'const b = Buffer.from("ğüşöçı", "utf8"); process.stdout.write(b.subarray(0, 1)); setTimeout(() => process.stdout.write(b.subarray(1)), 15);'
    ], 10_000);
    assert.equal(utf8Run.code, 0);
    assert.equal(utf8Run.stdout, "ğüşöçı");

    // normalizeClaudeInterview (pure helper)
    assert.equal(normalizeClaudeInterview(JSON.stringify({ type: "result", structured_output: { kind: "ready" } })), '{"kind":"ready"}');
    assert.equal(normalizeClaudeInterview(""), null);
    assert.equal(normalizeClaudeInterview("   "), null);
    assert.equal(normalizeClaudeInterview(JSON.stringify({ type: "result" })), null);
    assert.equal(normalizeClaudeInterview("no json here"), null);
    assert.equal(
      normalizeClaudeInterview(JSON.stringify({ type: "result", result: '{"kind":"questions","questions":[]}' })),
      '{"kind":"questions","questions":[]}'
    );
    assert.equal(
      normalizeClaudeInterview('warn\n' + JSON.stringify({ type: "result", structured_output: { kind: "draft" }, result: "x" })),
      '{"kind":"draft"}'
    );
    assert.equal(normalizeClaudeInterview('{"kind":"ready"}'), '{"kind":"ready"}');
    assert.deepEqual(
      readManagerJson(normalizeClaudeInterview(JSON.stringify({ type: "result", structured_output: { kind: "ready" } }))!),
      { kind: "ready" }
    );

    // adapter run() + result() via fake node executables (never spawns real claude/agy)
    const fakeClaude = {
      ...claude,
      exe: () => process.execPath,
      buildArgs: (req: { kind: string; prompt: string }) => ({
        args: ["-e", req.kind === "interview"
          ? 'process.stdout.write(JSON.stringify({type:"result",structured_output:{kind:"ready"}})); process.stderr.write("noise");'
          : 'process.stdout.write("CLAUDE-WORKER-OUT");'],
        ...(req.kind === "interview" ? { stdin: req.prompt } : {})
      })
    };
    const ivRun = fakeClaude.run({ kind: "interview", model: "sonnet", prompt: "hi", cwd: tmp, permission: "edits", addDirs: [], schema: "{}" });
    assert.equal(await waitClose(ivRun.child), 0);
    assert.equal(await ivRun.result(), '{"kind":"ready"}');
    assert.ok(ivRun.read().includes("noise"));

    const wkRun = fakeClaude.run({ kind: "worker", model: "sonnet", prompt: "hi", cwd: tmp, permission: "edits", addDirs: [] });
    assert.equal(await waitClose(wkRun.child), 0);
    assert.equal(await wkRun.result(), "CLAUDE-WORKER-OUT");

    const fakeAgy = {
      ...agy,
      exe: () => process.execPath,
      buildArgs: () => ({ args: ["-e", 'process.stdout.write("AGY-WORKER-OUT");'] })
    };
    const agyRun = fakeAgy.run({ kind: "worker", model: "gemini-4-neon-high", prompt: "hi", cwd: tmp, permission: "edits", addDirs: [] });
    assert.equal(await waitClose(agyRun.child), 0);
    assert.equal(await agyRun.result(), "AGY-WORKER-OUT");

    // adapter run() merges req.env and built.env (adapter's built.env wins on conflict)
    const mergeScript = path.join(tmp, "env-merge.cjs");
    writeFileSync(mergeScript, 'process.stdout.write(JSON.stringify({ r: process.env.X_REQ, b: process.env.X_BUILT, c: process.env.X_CONFLICT }));\n', "utf8");
    for (const base of [claude, agy]) {
      const fakeEnvEng = {
        ...base,
        exe: () => process.execPath,
        buildArgs: () => ({ args: [mergeScript], env: { X_BUILT: "built", X_CONFLICT: "built-wins" } })
      };
      const rEnv = fakeEnvEng.run({
        kind: "worker", model: "sonnet", prompt: "hi", cwd: tmp, permission: "edits", addDirs: [],
        env: { X_REQ: "req", X_CONFLICT: "req-loses" }
      } as never);
      assert.equal(await waitClose(rEnv.child), 0);
      assert.deepEqual(JSON.parse((await rEnv.result())!), { r: "req", b: "built", c: "built-wins" });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // workerLabel: agy stays bare model id; others use <engine>-<model>; /, ~, #, : become -; >48 chars -> first 40 + "-" + sha1[0..6]
  assert.equal(workerLabel({ engine: "agy", model: "gemini-4-neon-high" }), "gemini-4-neon-high");
  assert.equal(workerLabel({ engine: "claude", model: "opus-high" }), "claude-opus-high");
  assert.equal(workerLabel({ engine: "codex", model: "gpt-5.5@high" }), "codex-gpt-5.5@high");
  assert.equal(workerLabel({ engine: "opencode", model: "openrouter/~a/b:free#high" }), "opencode-openrouter--a-b-free-high");
  const exact48Model = "a/b-" + "x".repeat(35); // "opencode-a-b-" (13) + 35 = 48
  assert.equal(workerLabel({ engine: "opencode", model: exact48Model }), `opencode-a-b-${"x".repeat(35)}`);
  const longOcModelA = "openrouter/provider/" + "m".repeat(100);
  const longOcModelB = "openrouter/provider/" + "m".repeat(99) + "n";
  assert.equal(longOcModelA.length, 120);
  const longLabelA = workerLabel({ engine: "opencode", model: longOcModelA });
  assert.equal(longLabelA.length, 47);
  assert.equal(longLabelA, workerLabel({ engine: "opencode", model: longOcModelA }), "long workerLabel must be stable");
  assert.match(longLabelA, /^opencode-openrouter-provider-m{11}-[0-9a-f]{6}$/);
  const longLabelB = workerLabel({ engine: "opencode", model: longOcModelB });
  assert.equal(longLabelB.length, 47);
  assert.notEqual(longLabelA, longLabelB, "different long models with same prefix must hash distinctly");

  // teamTable uses engine label from registry with id fallback
  const tt = teamTable({
    team: {
      "1": { engine: "agy", model: "m1" },
      "2": { engine: "claude", model: "sonnet" },
      "3": { engine: "custom-eng", model: "m3" }
    }
  } as never);
  assert.ok(tt.includes("Antigravity / m1"), "teamTable agy label: " + tt);
  assert.ok(tt.includes("Claude Code / sonnet"), "teamTable claude label: " + tt);
  assert.ok(tt.includes("custom-eng / m3"), "teamTable fallback id: " + tt);

  // Task 5: Codex engine module
  const cx = getEngine("codex")!;
  assert.ok(cx, "codex engine must be registered");

  // EngineInfo metadata
  assert.equal(cx.id, "codex");
  assert.equal(cx.label, "Codex");
  assert.deepEqual(cx.efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(cx.effortSep, "@");
  assert.equal(cx.canManage, true);
  assert.equal(cx.mcp, true);
  assert.deepEqual(cx.permissions, ["edits", "sandbox", "full"]);
  assert.equal(cx.installHint, "npm i -g @openai/codex");

  // I1: findCodex = CODEX_PATH, then npm's global folder (Windows), then PATH (Windows: codex.exe/codex.cmd in PATHEXT order), else "codex"
  const { findCodex } = await import("../dist/engines/codex.js");
  const has = (...ps: string[]) => (p: string) => ps.includes(p);
  assert.equal(findCodex({ CODEX_PATH: "X:\\c.cmd", APPDATA: "C:\\R", PATH: "C:\\bin" }, has("C:\\R\\npm\\codex.cmd"), "win32"), "X:\\c.cmd");
  assert.equal(findCodex({ APPDATA: "C:\\R", PATH: "C:\\bin" }, has("C:\\R\\npm\\codex.cmd", "C:\\bin\\codex.exe"), "win32"), "C:\\R\\npm\\codex.cmd");
  assert.equal(findCodex({ APPDATA: "C:\\R", Path: '"C:\\nvm";;rel\\dir;C:\\fnm', PATHEXT: ".COM;.EXE;.BAT;.CMD" },
    has("C:\\fnm\\codex.cmd", "C:\\fnm\\codex.exe", "rel\\dir\\codex.cmd"), "win32"), "C:\\fnm\\codex.exe");
  assert.equal(findCodex({ APPDATA: "C:\\R", PATH: "C:\\a;C:\\b", PATHEXT: ".CMD;.EXE" }, has("C:\\b\\codex.exe", "C:\\b\\codex.cmd"), "win32"), "C:\\b\\codex.cmd");
  assert.equal(findCodex({ APPDATA: "C:\\R", PATH: "C:\\a;C:\\b" }, () => false, "win32"), "codex");
  assert.equal(findCodex({ PATH: "/usr/bin:/opt/n/bin" }, has("/opt/n/bin/codex"), "linux"), "/opt/n/bin/codex");
  assert.equal(findCodex({ PATH: "/usr/bin" }, () => false, "linux"), "codex");

  // exe() honors CODEX_PATH env override
  const prevCodex = process.env.CODEX_PATH;
  try {
    process.env.CODEX_PATH = "C:\\fake\\codex.cmd";
    assert.equal(cx.exe(), "C:\\fake\\codex.cmd");
  } finally {
    if (prevCodex === undefined) delete process.env.CODEX_PATH; else process.env.CODEX_PATH = prevCodex;
  }

  // buildArgs: worker with effort, large prompt via stdin, edits/sandbox/full permissions, addDirs, context7
  const w = cx.buildArgs({ kind: "worker", model: "gpt-5.5@high", prompt: "P".repeat(40_000), cwd: "C:\\w", permission: "edits", addDirs: ["D:\\a"] });
  assert.equal(w.args[0], "exec");
  assert.ok(w.args.includes("--model") && w.args[w.args.indexOf("--model") + 1] === "gpt-5.5");
  assert.ok(w.args.includes('model_reasoning_effort="high"'));
  assert.ok(w.args.includes("--ephemeral") && w.args.includes("--skip-git-repo-check"));
  assert.ok(w.args.includes("--add-dir") && w.args[w.args.indexOf("--add-dir") + 1] === "D:\\a");
  assert.ok(!w.args.some(a => a.includes("PPPP")));            // prompt via stdin
  assert.equal(w.stdin?.length, 40_000);
  assert.ok(w.args.includes('sandbox_mode="workspace-write"'));
  assert.ok(w.args.includes('approval_policy="never"'));
  assert.equal(w.args.at(-1), "-");

  const sbx = cx.buildArgs({ kind: "worker", model: "gpt-5.5", prompt: "x", cwd: "C:\\w", permission: "sandbox", addDirs: [], ctx7: { claudeConfig: "C:\\c7.json", agySettings: "C:\\c7-agy.json" } });
  assert.ok(sbx.args.includes('sandbox_mode="workspace-write"') && sbx.args.includes('approval_policy="never"'));
  assert.ok(sbx.args.includes('mcp_servers.context7.url="https://mcp.context7.com/mcp"'));
  assert.equal(sbx.args.at(-1), "-");

  const f = cx.buildArgs({ kind: "worker", model: "gpt-5.5", prompt: "x", cwd: "C:\\w", permission: "full", addDirs: [] });
  assert.ok(f.args.includes("--dangerously-bypass-approvals-and-sandbox"));
  assert.ok(!f.args.some(a => a.startsWith("model_reasoning_effort")));
  assert.ok(!f.args.some(a => a.startsWith("sandbox_mode")));

  // buildArgs: manager MCP servers (stdio + http + quoted non-bare key)
  const m = cx.buildArgs({
    kind: "manager", model: "gpt-5.5", prompt: "x", cwd: "C:\\w", permission: "edits", addDirs: [],
    mcp: {
      servers: {
        collab: { command: "C:\\node\\node.exe", args: ["C:\\x\\index.js"], env: { ROLE: "manager" } },
        context7: { type: "http", url: "https://mcp.context7.com/mcp" },
        "plugin:design:figma": { type: "http", url: "https://mcp.figma.com/mcp" }
      },
      allowTools: []
    }
  });
  assert.ok(m.args.includes('mcp_servers.collab.command="C:\\\\node\\\\node.exe"'));
  assert.ok(m.args.includes('mcp_servers.collab.args=["C:\\\\x\\\\index.js"]'));
  assert.ok(m.args.includes('mcp_servers.collab.env={ROLE="manager"}'));
  assert.ok(m.args.includes('mcp_servers.context7.url="https://mcp.context7.com/mcp"'));
  assert.ok(m.args.includes('mcp_servers."plugin:design:figma".url="https://mcp.figma.com/mcp"'));
  assert.equal(m.args.at(-1), "-");

  // buildArgs: interview (--output-schema, -o, pure: no files created yet)
  const { existsSync } = await import("node:fs");
  const { COLLAB_DIR } = await import("../dist/store.js");
  const iv = cx.buildArgs({ kind: "interview", model: "gpt-5.5", prompt: "x", cwd: "C:\\w", permission: "edits", addDirs: [], schema: "{}" });
  assert.ok(iv.args.includes("--output-schema") && iv.args.includes("-o") && iv.outFile && iv.schemaFile);
  assert.equal(path.dirname(iv.schemaFile!), path.join(COLLAB_DIR, "tmp"));
  assert.equal(path.dirname(iv.outFile!), path.join(COLLAB_DIR, "tmp"));
  assert.match(path.basename(iv.schemaFile!), /^codex-.*\.json$/);
  assert.match(path.basename(iv.outFile!), /^codex-.*\.json$/);
  assert.equal(iv.args[iv.args.indexOf("--output-schema") + 1], iv.schemaFile);
  assert.equal(iv.args[iv.args.indexOf("-o") + 1], iv.outFile);
  assert.equal(iv.args.at(-1), "-");
  assert.equal(existsSync(iv.schemaFile!), false, "buildArgs must be pure and not create temp files");

  // I2: an interview turn is read-only Q&A whatever the permission (workers and the manager keep the permission mapping)
  for (const permission of ["edits", "sandbox", "full"] as const) {
    const ivp = cx.buildArgs({ kind: "interview", model: "gpt-5.5", prompt: "x", cwd: "C:\\w", permission, addDirs: [], schema: "{}" });
    assert.ok(ivp.args.includes('sandbox_mode="read-only"') && ivp.args.includes('approval_policy="never"'), `interview/${permission} must be read-only`);
    assert.ok(!ivp.args.includes('sandbox_mode="workspace-write"') && !ivp.args.includes("--dangerously-bypass-approvals-and-sandbox"), `interview/${permission}`);
  }
  assert.ok(m.args.includes('sandbox_mode="workspace-write"'), "manager keeps workspace-write");

  // M2: worker and manager runs also write the final message to a temp -o file (no schema file)
  for (const b of [w, sbx, f, m]) {
    assert.ok(b.outFile && !b.schemaFile, "worker/manager: outFile only");
    assert.equal(path.dirname(b.outFile!), path.join(COLLAB_DIR, "tmp"));
    assert.match(path.basename(b.outFile!), /^codex-.*\.txt$/);
    assert.equal(b.args[b.args.indexOf("-o") + 1], b.outFile);
    assert.ok(!b.args.includes("--output-schema"));
    assert.equal(existsSync(b.outFile!), false, "buildArgs must be pure and not create temp files");
  }

  // split / join / validModel / parseQualified / loginCommand
  assert.deepEqual(cx.split("gpt-5.5@xhigh"), { model: "gpt-5.5", effort: "xhigh" });
  assert.deepEqual(cx.split("gpt-6-luna@max"), { model: "gpt-6-luna", effort: "max" });
  assert.deepEqual(cx.split("gpt-5.5"), { model: "gpt-5.5" });
  assert.equal(cx.join("gpt-5.5", "high"), "gpt-5.5@high");
  assert.equal(cx.join("gpt-5.5"), "gpt-5.5");
  assert.equal(cx.validModel("gpt-5.5", []), true);
  assert.equal(cx.validModel("gpt-5.5@high", []), true);
  assert.equal(cx.validModel("gpt-6-luna@max", []), true);
  assert.equal(cx.validModel("custom-unlisted-model@low", []), true);
  assert.equal(cx.validModel("gpt-6-luna@ultra", []), false);
  assert.equal(cx.validModel("bad@model@x", []), false);
  assert.equal(cx.validModel("bad@model@high", []), false);
  assert.equal(cx.validModel("bad id", []), false);
  const cxKnown = [{ id: "gpt-6-luna", name: "GPT-6-Luna" }, { id: "gpt-5.6-luna", name: "GPT-5.6-Luna" }];
  assert.equal(cx.validModel("gpt-6-luna", cxKnown), true);
  assert.equal(cx.validModel("gpt-6-luna@high", cxKnown), true);
  assert.equal(cx.validModel("gpt-6-luna@max", cxKnown), true);
  assert.equal(cx.validModel("gpt-5.5", cxKnown), false);
  assert.equal(cx.validModel("gpt-5.5@high", cxKnown), false);
  assert.equal(cx.validModel("gpt-6-luna@ultra", cxKnown), false);
  assert.equal(cx.validModel("bad@model@high", cxKnown), false);
  assert.deepEqual(parseQualified("codex:gpt-5.5@high"), { engine: "codex", model: "gpt-5.5@high" });
  assert.deepEqual(cx.loginCommand(), ["login"]);

  // Pure Codex helpers + run()/result() via fake node executables (never spawns real codex)
  const codexMod = await import("../dist/engines/codex.js");
  const { tomlString, parseCodexStatus, parseCodexModels, resolveCodexJs, toStrictSchema, stripNulls } = codexMod;
  const { INTERVIEW_SCHEMA, validateTurn } = await import("../dist/interview.js");
  assert.equal("CODEX_MODELS" in codexMod, false, "static CODEX_MODELS must be removed");
  assert.deepEqual(
    parseCodexModels(JSON.stringify({
      models: [
        { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list", supported_reasoning_levels: [{ effort: "max" }] },
        { slug: "gpt-reserve", display_name: "GPT-Reserve", visibility: "hide" },
        { slug: "gpt-5.6-luna", visibility: "list" },
        { slug: "gpt-empty-name", display_name: "", visibility: "list" },
        { slug: "bad@slug", display_name: "Bad At", visibility: "list" },
        { slug: "bad slug", display_name: "Bad Space", visibility: "list" },
        { slug: "", display_name: "Empty", visibility: "list" },
        { slug: "no-vis", display_name: "No Vis" }
      ]
    })),
    [
      { id: "gpt-6-luna", name: "GPT-6-Luna" },
      { id: "gpt-5.6-luna", name: "gpt-5.6-luna" },
      { id: "gpt-empty-name", name: "gpt-empty-name" }
    ]
  );
  assert.deepEqual(parseCodexModels("not json"), []);
  assert.deepEqual(parseCodexModels(""), []);
  assert.deepEqual(parseCodexModels("{}"), []);
  assert.deepEqual(parseCodexModels("null"), []);
  assert.deepEqual(parseCodexModels('{"models":"nope"}'), []);
  assert.equal(tomlString('a\\b"c\nd'), '"a\\\\b\\"c\\nd"');
  assert.deepEqual(parseCodexStatus(null, "", "", "ENOENT"), { state: "missing" });
  assert.deepEqual(parseCodexStatus(0, "Logged in using ChatGPT\n", ""), { state: "ready", detail: "ChatGPT hesabıyla giriş yapılmış" });
  assert.deepEqual(parseCodexStatus(1, "", "Not logged in\n"), { state: "logged-out" });
  const apiKeySt = parseCodexStatus(0, "API key configured - sk-ab***yz\n", "");
  assert.deepEqual(apiKeySt, { state: "ready", detail: "API anahtarıyla giriş yapılmış" });
  assert.ok(!JSON.stringify(apiKeySt).includes("sk-"));
  assert.deepEqual(parseCodexStatus(0, "Something unexpected sk-zz\n", ""), { state: "ready" });

  // Task 8b: toStrictSchema and stripNulls (OpenAI strict mode for Codex interview schema)
  const schemaCopy = JSON.parse(JSON.stringify(INTERVIEW_SCHEMA));
  const strictIv = toStrictSchema(INTERVIEW_SCHEMA) as Record<string, unknown>;
  assert.deepEqual(INTERVIEW_SCHEMA, schemaCopy, "toStrictSchema must not mutate INTERVIEW_SCHEMA");
  let strictObjCount = 0;
  const walkStrict = (node: unknown, at: string): void => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const rec = node as Record<string, unknown>;
    const isObj = rec.type === "object" || (Array.isArray(rec.type) && rec.type.includes("object"));
    if (isObj) {
      strictObjCount++;
      assert.equal(rec.additionalProperties, false, `${at} must have additionalProperties: false`);
      const props = rec.properties as Record<string, unknown>;
      assert.ok(props && typeof props === "object" && !Array.isArray(props), `${at} must have properties`);
      assert.deepEqual(rec.required, Object.keys(props), `${at}.required must equal all property keys`);
    }
    if (rec.properties && typeof rec.properties === "object" && !Array.isArray(rec.properties)) {
      for (const [k, v] of Object.entries(rec.properties as Record<string, unknown>)) walkStrict(v, `${at}.properties.${k}`);
    }
    if (Array.isArray(rec.items)) {
      rec.items.forEach((it, i) => walkStrict(it, `${at}.items[${i}]`));
    } else if (rec.items) {
      walkStrict(rec.items, `${at}.items`);
    }
  };
  walkStrict(strictIv, "root");
  assert.equal(strictObjCount, 6, "INTERVIEW_SCHEMA has 6 object nodes");
  const sProps = strictIv.properties as Record<string, Record<string, unknown>>;
  assert.deepEqual(sProps.kind, { type: "string", enum: ["questions", "draft", "ready"] });
  assert.deepEqual(sProps.questions!.type, ["array", "null"]);
  assert.deepEqual(sProps.draft!.type, ["object", "null"]);
  const optProps = (((sProps.questions!.items as Record<string, unknown>).properties as Record<string, Record<string, unknown>>).options!.items as Record<string, unknown>).properties as Record<string, Record<string, unknown>>;
  assert.deepEqual(optProps.label, { type: "string" });
  assert.deepEqual(optProps.description, { type: ["string", "null"] });
  assert.deepEqual(optProps.recommended, { type: ["boolean", "null"] });
  const draftProps = sProps.draft!.properties as Record<string, Record<string, unknown>>;
  assert.deepEqual(draftProps.teams!.type, ["array", "null"]);

  // toStrictSchema edge cases: optional enum, array type, already-nullable, tuple items, other keywords, deep copy
  const edgeIn = {
    type: "object",
    title: "Edge",
    properties: {
      optEnum: { type: "string", enum: ["a", "b"], description: "pick" },
      arrType: { type: ["string", "number"] },
      alreadyNull: { type: ["string", "null"], enum: ["x", null] },
      tuple: { type: "array", minItems: 1, items: [{ type: "object", properties: { k: { type: "string" } } }] }
    },
    required: []
  };
  const edgeCopy = JSON.parse(JSON.stringify(edgeIn));
  const edgeOut = toStrictSchema(edgeIn) as Record<string, unknown>;
  assert.equal(edgeOut.title, "Edge");
  assert.equal(edgeOut.additionalProperties, false);
  assert.deepEqual(edgeOut.required, ["optEnum", "arrType", "alreadyNull", "tuple"]);
  const eProps = edgeOut.properties as Record<string, Record<string, unknown>>;
  assert.deepEqual(eProps.optEnum, { type: ["string", "null"], enum: ["a", "b", null], description: "pick" });
  assert.deepEqual(eProps.arrType, { type: ["string", "number", "null"] });
  assert.deepEqual(eProps.alreadyNull, { type: ["string", "null"], enum: ["x", null] });
  assert.equal(eProps.tuple!.minItems, 1);
  assert.deepEqual(eProps.tuple!.type, ["array", "null"]);
  assert.deepEqual((eProps.tuple!.items as unknown[])[0], {
    type: "object",
    additionalProperties: false,
    properties: { k: { type: ["string", "null"] } },
    required: ["k"]
  });
  (eProps.optEnum!.enum as unknown[]).push("mutated");
  assert.deepEqual(edgeIn, edgeCopy, "mutating toStrictSchema output must not mutate input");

  // stripNulls: drops null object keys recursively, keeps null array elements and falsy non-null values, deep copy
  const stripped = stripNulls({
    kind: "questions",
    questions: [{ id: "a", options: [{ label: "x", description: null }] }],
    draft: null
  }) as { kind: string; questions: { id: string; options: Record<string, unknown>[] }[] };
  assert.deepEqual(stripped, { kind: "questions", questions: [{ id: "a", options: [{ label: "x" }] }] });
  assert.equal("draft" in stripped, false);
  assert.equal("description" in stripped.questions[0]!.options[0]!, false);

  const nullArrIn = { list: [1, null, { keep: false, zero: 0, empty: "", drop: null }], topNull: null };
  const nullArrCopy = JSON.parse(JSON.stringify(nullArrIn));
  assert.deepEqual(stripNulls(nullArrIn), { list: [1, null, { keep: false, zero: 0, empty: "" }] });
  assert.deepEqual(nullArrIn, nullArrCopy, "stripNulls must not mutate input");
  assert.equal(stripNulls(null), null);

  const cxTmp = mkdtempSync(path.join(os.tmpdir(), "codex-smoke-"));
  try {
    // 1. Interview run: writes schemaFile, reads outFile, deletes both temp files after close
    const ivScript = path.join(cxTmp, "fake-iv.mjs");
    writeFileSync(ivScript, [
      'import fs from "node:fs";',
      'const a = process.argv.slice(2);',
      'const sFile = a[a.indexOf("--output-schema") + 1];',
      'const oFile = a[a.indexOf("-o") + 1];',
      'const schema = JSON.parse(fs.readFileSync(sFile, "utf8"));',
      'let stdin = "";',
      'process.stdin.setEncoding("utf8");',
      'process.stdin.on("data", c => { stdin += c; });',
      'process.stdin.on("end", () => {',
      '  fs.writeFileSync(oFile, JSON.stringify({ kind: "ready", sawSchema: schema.type, sawStdin: stdin }), "utf8");',
      '});'
    ].join("\n"), "utf8");
    const ivFiles: { schemaFile?: string; outFile?: string } = {};
    const fakeCxIv = {
      ...cx,
      exe: () => process.execPath,
      buildArgs: (req: Parameters<typeof cx.buildArgs>[0]) => {
        const built = cx.buildArgs(req);
        const schemaFile = path.join(cxTmp, "codex-iv-schema.json");
        const outFile = path.join(cxTmp, "codex-iv-out.json");
        ivFiles.schemaFile = schemaFile;
        ivFiles.outFile = outFile;
        const args = built.args.map(a => (a === built.schemaFile ? schemaFile : a === built.outFile ? outFile : a));
        return { ...built, args: [ivScript, ...args], schemaFile, outFile };
      }
    };
    const cxIvRun = fakeCxIv.run({ kind: "interview", model: "gpt-5.5", prompt: "HELLO-STDIN", cwd: cxTmp, permission: "edits", addDirs: [], schema: '{"type":"object"}' });
    assert.equal(await waitClose(cxIvRun.child), 0);
    const cxIvRes = await cxIvRun.result();
    assert.deepEqual(JSON.parse(cxIvRes!), { kind: "ready", sawSchema: "object", sawStdin: "HELLO-STDIN" });
    assert.equal(existsSync(ivFiles.schemaFile!), false, "schemaFile must be deleted after close");
    assert.equal(existsSync(ivFiles.outFile!), false, "outFile must be deleted after close");

    // 1b. Interview run with INTERVIEW_SCHEMA: writes strict schema, strips nulls from -o JSON, keeps non-JSON and bad schema fallback
    const strictIvScript = path.join(cxTmp, "fake-strict-iv.mjs");
    writeFileSync(strictIvScript, [
      'import fs from "node:fs";',
      'const a = process.argv.slice(2);',
      'const sFile = a[a.indexOf("--output-schema") + 1];',
      'const oFile = a[a.indexOf("-o") + 1];',
      'const rawSchema = fs.readFileSync(sFile, "utf8");',
      'let stdin = "";',
      'process.stdin.setEncoding("utf8");',
      'process.stdin.on("data", c => { stdin += c; });',
      'process.stdin.on("end", () => {',
      '  if (stdin === "RAW-OUT") { fs.writeFileSync(oFile, "not valid json", "utf8"); return; }',
      '  if (stdin === "BAD-SCHEMA") { fs.writeFileSync(oFile, JSON.stringify({ rawSchema, drop: null }), "utf8"); return; }',
      '  const schema = JSON.parse(rawSchema);',
      '  if (schema.additionalProperties !== false || schema.properties.draft.additionalProperties !== false) process.exit(7);',
      '  if (JSON.stringify(schema.properties.draft.type) !== JSON.stringify(["object", "null"])) process.exit(8);',
      '  fs.writeFileSync(oFile, JSON.stringify({',
      '    kind: "questions",',
      '    questions: [',
      '      { id: "q1", header: "H1", text: "T1?", multi: false, options: [{ label: "A", description: null, recommended: null }, { label: "B", description: "d", recommended: true }] },',
      '      { id: "q2", header: "H2", text: "T2?", multi: false, options: [{ label: "X", description: null, recommended: null }, { label: "Y", description: null, recommended: null }] }',
      '    ],',
      '    draft: null',
      '  }), "utf8");',
      '});'
    ].join("\n"), "utf8");
    const fakeCxStrict = {
      ...cx,
      exe: () => process.execPath,
      buildArgs: (req: Parameters<typeof cx.buildArgs>[0]) => {
        const built = cx.buildArgs(req);
        const tag = Math.random().toString(16).slice(2);
        const schemaFile = path.join(cxTmp, `codex-s-${tag}-schema.json`);
        const outFile = path.join(cxTmp, `codex-s-${tag}-out.json`);
        const args = built.args.map(a => (a === built.schemaFile ? schemaFile : a === built.outFile ? outFile : a));
        return { ...built, args: [strictIvScript, ...args], schemaFile, outFile };
      }
    };
    const strictRun = fakeCxStrict.run({
      kind: "interview", model: "gpt-5.5", prompt: "STRICT", cwd: cxTmp, permission: "edits", addDirs: [],
      schema: JSON.stringify(INTERVIEW_SCHEMA)
    });
    assert.equal(await waitClose(strictRun.child), 0);
    const strictRes = await strictRun.result();
    const parsedStrictRes = JSON.parse(strictRes!) as { kind: string; questions: { options: Record<string, unknown>[] }[] };
    assert.equal("draft" in parsedStrictRes, false);
    assert.equal("description" in parsedStrictRes.questions[0]!.options[0]!, false);
    assert.equal("recommended" in parsedStrictRes.questions[0]!.options[0]!, false);
    assert.equal(validateTurn(readManagerJson(strictRes!), false).ok, true);

    const rawOutRun = fakeCxStrict.run({
      kind: "interview", model: "gpt-5.5", prompt: "RAW-OUT", cwd: cxTmp, permission: "edits", addDirs: [],
      schema: JSON.stringify(INTERVIEW_SCHEMA)
    });
    assert.equal(await waitClose(rawOutRun.child), 0);
    assert.equal(await rawOutRun.result(), "not valid json");

    const badSchemaRun = fakeCxStrict.run({
      kind: "interview", model: "gpt-5.5", prompt: "BAD-SCHEMA", cwd: cxTmp, permission: "edits", addDirs: [],
      schema: "{bad-json"
    });
    assert.equal(await waitClose(badSchemaRun.child), 0);
    assert.deepEqual(JSON.parse((await badSchemaRun.result())!), { rawSchema: "{bad-json" });

    // 2. Interview run with empty/missing outFile returns null and still deletes schemaFile
    const ivEmptyFiles: { schemaFile?: string; outFile?: string } = {};
    const fakeCxEmpty = {
      ...cx,
      exe: () => process.execPath,
      buildArgs: (req: Parameters<typeof cx.buildArgs>[0]) => {
        const built = cx.buildArgs(req);
        const schemaFile = path.join(cxTmp, "codex-empty-schema.json");
        const outFile = path.join(cxTmp, "codex-empty-out.json");
        ivEmptyFiles.schemaFile = schemaFile;
        ivEmptyFiles.outFile = outFile;
        return { ...built, args: ["-e", "process.exit(0)"], schemaFile, outFile };
      }
    };
    const emptyRun = fakeCxEmpty.run({ kind: "interview", model: "gpt-5.5", prompt: "x", cwd: cxTmp, permission: "edits", addDirs: [], schema: "{}" });
    assert.equal(await waitClose(emptyRun.child), 0);
    assert.equal(await emptyRun.result(), null);
    assert.equal(existsSync(ivEmptyFiles.schemaFile!), false, "schemaFile must be deleted even when outFile is missing");

    // 2b. M2: worker/manager result() is the -o final message when present (temp file removed after close), else the output tail
    const finalScript = path.join(cxTmp, "fake-final.mjs");
    writeFileSync(finalScript, [
      'import fs from "node:fs";',
      'const a = process.argv.slice(2);',
      'const oFile = a[a.indexOf("-o") + 1];',
      'let stdin = "";',
      'process.stdin.setEncoding("utf8");',
      'process.stdin.on("data", c => { stdin += c; });',
      'process.stdin.on("end", () => {',
      '  process.stderr.write("progress noise\\n");',
      '  process.stdout.write("tail text\\n");',
      '  if (stdin === "WRITE") fs.writeFileSync(oFile, "\\nFINAL MESSAGE\\n", "utf8");',
      '  if (stdin === "EMPTY") fs.writeFileSync(oFile, "  \\n", "utf8");',
      '});'
    ].join("\n"), "utf8");
    const finalOut: string[] = [];
    const fakeCxFinal = {
      ...cx,
      exe: () => process.execPath,
      buildArgs: (req: Parameters<typeof cx.buildArgs>[0]) => {
        const built = cx.buildArgs(req);
        const outFile = path.join(cxTmp, `codex-final-${finalOut.length}-out.txt`);
        finalOut.push(outFile);
        const args = built.args.map(a => (a === built.outFile ? outFile : a));
        return { ...built, args: [finalScript, ...args], outFile };
      }
    };
    for (const kind of ["worker", "manager"] as const) {
      const wrote = fakeCxFinal.run({ kind, model: "gpt-5.5", prompt: "WRITE", cwd: cxTmp, permission: "edits", addDirs: [] });
      assert.equal(await waitClose(wrote.child), 0);
      assert.equal(await wrote.result(), "FINAL MESSAGE", `${kind}: result() is the -o file text`);
      assert.ok(wrote.read().includes("progress noise"), `${kind}: read() stays the live log`);
      assert.equal(existsSync(finalOut.at(-1)!), false, `${kind}: the -o file is deleted after close`);
      for (const prompt of ["NONE", "EMPTY"]) {
        const tail = fakeCxFinal.run({ kind, model: "gpt-5.5", prompt, cwd: cxTmp, permission: "edits", addDirs: [] });
        assert.equal(await waitClose(tail.child), 0);
        const res = (await tail.result())!;
        assert.ok(res.includes("tail text") && res.includes("progress noise"), `${kind}/${prompt}: falls back to the output tail`);
        assert.equal(existsSync(finalOut.at(-1)!), false, `${kind}/${prompt}: no -o file is left behind`);
      }
    }

    // 3. Windows .cmd launch paths: preferred npm JS entry via process.execPath + cmd.exe /d /s /c fallback
    const npmPrefix = path.join(cxTmp, "npm-prefix");
    const jsEntry = path.join(npmPrefix, "node_modules", "@openai", "codex", "bin", "codex.js");
    const cmdShim = path.join(npmPrefix, "codex.cmd");
    mkdirSync(path.dirname(jsEntry), { recursive: true });
    writeFileSync(jsEntry, [
      'let stdin = "";',
      'process.stdin.setEncoding("utf8");',
      'process.stdin.on("data", c => { stdin += c; });',
      'process.stdin.on("end", () => { process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), stdin })); });'
    ].join("\n"), "utf8");
    writeFileSync(cmdShim, "@echo off\r\nexit /b 99\r\n", "utf8"); // if .cmd ran instead of JS, exit would be 99

    assert.equal(resolveCodexJs(cmdShim), jsEntry);
    assert.equal(resolveCodexJs(path.join(cxTmp, "no-js.cmd")), null);

    if (process.platform === "win32") {
      // Preferred path: runs codex.js directly via process.execPath (ignores failing .cmd shim)
      const fakeViaJs = { ...cx, exe: () => cmdShim };
      const jsRun = fakeViaJs.run({
        kind: "manager", model: "gpt-5.5@high", prompt: "VIA-JS-STDIN", cwd: cxTmp, permission: "edits", addDirs: ["C:\\My Dir"],
        mcp: { servers: { collab: { command: "C:\\node\\node.exe", args: ["C:\\x\\index.js"], env: { ROLE: "manager" } } }, allowTools: [] }
      });
      assert.equal(await waitClose(jsRun.child), 0);
      const jsOut = JSON.parse((await jsRun.result())!);
      assert.equal(jsOut.stdin, "VIA-JS-STDIN");
      assert.ok(jsOut.argv.includes('mcp_servers.collab.command="C:\\\\node\\\\node.exe"'));
      assert.ok(jsOut.argv.includes("C:\\My Dir"));

      // Fallback path: .cmd without sibling node_modules/@openai/codex/bin/codex.js uses cmd.exe /d /s /c
      const fbDir = path.join(cxTmp, "fallback dir (1)");
      mkdirSync(fbDir, { recursive: true });
      const echoJs = path.join(fbDir, "echo.js");
      const fbCmd = path.join(fbDir, "codex.cmd");
      writeFileSync(echoJs, [
        'let stdin = "";',
        'process.stdin.setEncoding("utf8");',
        'process.stdin.on("data", c => { stdin += c; });',
        'process.stdin.on("end", () => { process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), stdin })); });'
      ].join("\n"), "utf8");
      writeFileSync(fbCmd, `@echo off\r\n"${process.execPath}" "${echoJs}" %*\r\n`, "utf8");
      const fakeViaCmd = { ...cx, exe: () => fbCmd };
      const cmdRun = fakeViaCmd.run({
        kind: "manager", model: "gpt-5.5@high", prompt: "VIA-CMD-STDIN", cwd: cxTmp, permission: "edits", addDirs: ["C:\\My Dir (x86)"],
        mcp: { servers: { collab: { command: "C:\\node\\node.exe", args: ["C:\\x\\index.js"], env: { ROLE: "manager", SPEC: "a&b|c" } } }, allowTools: [] }
      });
      assert.equal(await waitClose(cmdRun.child), 0);
      const cmdOut = JSON.parse((await cmdRun.result())!);
      assert.equal(cmdOut.stdin, "VIA-CMD-STDIN");
      assert.ok(cmdOut.argv.includes('model_reasoning_effort="high"'));
      assert.ok(cmdOut.argv.includes('mcp_servers.collab.command="C:\\\\node\\\\node.exe"'));
      assert.ok(cmdOut.argv.includes('mcp_servers.collab.env={ROLE="manager",SPEC="a&b|c"}'));
      assert.ok(cmdOut.argv.includes("C:\\My Dir (x86)"));

      // 4. models() + status() via shared exe resolution: large >260 KB output, 10 min cache, force refresh, failure fallback, missing exe
      const mDir = path.join(cxTmp, "models-prefix");
      const mJs = path.join(mDir, "node_modules", "@openai", "codex", "bin", "codex.js");
      const mCmd = path.join(mDir, "codex.cmd");
      const mModeFile = path.join(cxTmp, "models-mode.txt");
      const mCountFile = path.join(cxTmp, "models-count.txt");
      mkdirSync(path.dirname(mJs), { recursive: true });
      writeFileSync(mModeFile, "ok1", "utf8");
      writeFileSync(mCountFile, "0", "utf8");
      writeFileSync(mJs, [
        'const fs = require("node:fs");',
        'const a = process.argv.slice(2).join(" ");',
        'if (a === "login status") { process.stdout.write("Logged in using ChatGPT\\n"); process.exit(0); }',
        'if (a !== "debug models") process.exit(2);',
        `const n = Number(fs.readFileSync(${JSON.stringify(mCountFile)}, "utf8")) + 1;`,
        `fs.writeFileSync(${JSON.stringify(mCountFile)}, String(n), "utf8");`,
        `const mode = fs.readFileSync(${JSON.stringify(mModeFile)}, "utf8").trim();`,
        'if (mode === "fail") { process.stderr.write("boom\\n"); process.exit(1); }',
        'if (mode === "empty") { process.stdout.write("{not json"); process.exit(0); }',
        'const pad = "x".repeat(260_000);',
        'const payload = mode === "ok1" ? { models: [',
        '  { slug: "gpt-reserve", display_name: "Reserve", visibility: "hide", pad },',
        '  { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list" },',
        '  { slug: "gpt-5.6-luna", visibility: "list" }',
        '] } : { models: [{ slug: "gpt-6-luna", display_name: "GPT-6-Luna v2", visibility: "list" }] };',
        'process.stdout.write(JSON.stringify(payload));'
      ].join("\n"), "utf8");
      writeFileSync(mCmd, "@echo off\r\nexit /b 99\r\n", "utf8");

      const fakeModelsCx = { ...cx, exe: () => mCmd };
      assert.deepEqual(await fakeModelsCx.status(), { state: "ready", detail: "ChatGPT hesabıyla giriş yapılmış" });
      assert.deepEqual(await fakeModelsCx.models(), [
        { id: "gpt-6-luna", name: "GPT-6-Luna" },
        { id: "gpt-5.6-luna", name: "gpt-5.6-luna" }
      ]);
      assert.equal(readFileSync(mCountFile, "utf8"), "1");
      // Second call within TTL uses cache without spawning
      assert.deepEqual(await fakeModelsCx.models(), [
        { id: "gpt-6-luna", name: "GPT-6-Luna" },
        { id: "gpt-5.6-luna", name: "gpt-5.6-luna" }
      ]);
      assert.equal(readFileSync(mCountFile, "utf8"), "1");
      // force=true bypasses TTL and updates cache
      writeFileSync(mModeFile, "ok2", "utf8");
      assert.deepEqual(await fakeModelsCx.models(true), [{ id: "gpt-6-luna", name: "GPT-6-Luna v2" }]);
      assert.equal(readFileSync(mCountFile, "utf8"), "2");
      // Failure / empty parse return the last good cache
      writeFileSync(mModeFile, "fail", "utf8");
      assert.deepEqual(await fakeModelsCx.models(true), [{ id: "gpt-6-luna", name: "GPT-6-Luna v2" }]);
      assert.equal(readFileSync(mCountFile, "utf8"), "3");
      writeFileSync(mModeFile, "empty", "utf8");
      assert.deepEqual(await fakeModelsCx.models(true), [{ id: "gpt-6-luna", name: "GPT-6-Luna v2" }]);
      assert.equal(readFileSync(mCountFile, "utf8"), "4");

      // Cold cache failure returns []
      const failDir = path.join(cxTmp, "models-fail");
      const failJs = path.join(failDir, "node_modules", "@openai", "codex", "bin", "codex.js");
      const failCmd = path.join(failDir, "codex.cmd");
      mkdirSync(path.dirname(failJs), { recursive: true });
      writeFileSync(failJs, "process.exit(1);\n", "utf8");
      writeFileSync(failCmd, "@echo off\r\nexit /b 99\r\n", "utf8");
      assert.deepEqual(await ({ ...cx, exe: () => failCmd }).models(), []);

      // Fallback .cmd shim without sibling codex.js works for models() too
      const fbModelsDir = path.join(cxTmp, "fb-models");
      mkdirSync(fbModelsDir, { recursive: true });
      const fbModelsJs = path.join(fbModelsDir, "m.js");
      const fbModelsCmd = path.join(fbModelsDir, "codex.cmd");
      writeFileSync(fbModelsJs, 'if (process.argv.slice(2).join(" ") === "debug models") process.stdout.write(JSON.stringify({ models: [{ slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list" }] }));\n', "utf8");
      writeFileSync(fbModelsCmd, `@echo off\r\n"${process.execPath}" "${fbModelsJs}" %*\r\n`, "utf8");
      assert.deepEqual(await ({ ...cx, exe: () => fbModelsCmd }).models(), [{ id: "gpt-6-luna", name: "GPT-6-Luna" }]);

      // M3: a spawn error (ENOENT) returns the last good cache like the other failures
      const prevComSpec = process.env.ComSpec;
      try {
        process.env.ComSpec = path.join(cxTmp, "no-such-cmd.exe");
        assert.deepEqual(await ({ ...cx, exe: () => fbModelsCmd }).models(true), [{ id: "gpt-6-luna", name: "GPT-6-Luna" }]);
      } finally {
        if (prevComSpec === undefined) delete process.env.ComSpec; else process.env.ComSpec = prevComSpec;
      }

      // M3: concurrent calls share one `debug models` process; a failure is not retried for 60 s; force bypasses both
      const dDir = path.join(cxTmp, "models-dedupe");
      const dJs = path.join(dDir, "node_modules", "@openai", "codex", "bin", "codex.js");
      const dCmd = path.join(dDir, "codex.cmd");
      const dMode = path.join(cxTmp, "dedupe-mode.txt");
      const dCount = path.join(cxTmp, "dedupe-count.txt");
      mkdirSync(path.dirname(dJs), { recursive: true });
      writeFileSync(dMode, "fail", "utf8");
      writeFileSync(dCount, "", "utf8");
      writeFileSync(dJs, [
        'const fs = require("node:fs");',
        `fs.appendFileSync(${JSON.stringify(dCount)}, "x", "utf8");`,
        `const mode = fs.readFileSync(${JSON.stringify(dMode)}, "utf8").trim();`,
        'setTimeout(() => {',
        '  if (mode === "fail") process.exit(1);',
        '  process.stdout.write(JSON.stringify({ models: [{ slug: "gpt-d", display_name: "D", visibility: "list" }] }));',
        '}, 300);'
      ].join("\n"), "utf8");
      writeFileSync(dCmd, "@echo off\r\nexit /b 99\r\n", "utf8");
      const dCx = { ...cx, exe: () => dCmd };
      const count = () => String(readFileSync(dCount, "utf8").length); // one "x" per process: safe for parallel runs
      const realNow = Date.now;
      const shiftNow = (ms: number) => { Date.now = () => realNow() + ms; };
      try {
        assert.deepEqual(await Promise.all([dCx.models(), dCx.models(), dCx.models()]), [[], [], []]);
        assert.equal(count(), "1", "concurrent cold calls share one process");
        assert.deepEqual(await dCx.models(), []);
        assert.equal(count(), "1", "a failed fetch with no cache is not retried within 60 s");
        shiftNow(61_000);
        assert.deepEqual(await dCx.models(), []);
        assert.equal(count(), "2", "retried after 60 s");
        assert.deepEqual(await dCx.models(true), []);
        assert.equal(count(), "3", "force bypasses the negative cache");
        writeFileSync(dMode, "ok", "utf8");
        assert.deepEqual(await dCx.models(), []);
        assert.equal(count(), "3", "still inside the 60 s window of the last failure");
        const forced = await Promise.all([dCx.models(true), dCx.models(true)]);
        assert.deepEqual(forced, [[{ id: "gpt-d", name: "D" }], [{ id: "gpt-d", name: "D" }]]);
        assert.equal(count(), "5", "force does not join an in-flight fetch");
        const shared = await Promise.all([dCx.models(), dCx.models()]);
        assert.deepEqual(shared, [[{ id: "gpt-d", name: "D" }], [{ id: "gpt-d", name: "D" }]]);
        assert.equal(count(), "5", "fresh cache: no process");
        // a stale cache whose refresh fails keeps serving the cache and also waits 60 s before the next try
        writeFileSync(dMode, "fail", "utf8");
        shiftNow(61_000 + 11 * 60_000);
        assert.deepEqual(await dCx.models(), [{ id: "gpt-d", name: "D" }]);
        assert.equal(count(), "6");
        assert.deepEqual(await dCx.models(), [{ id: "gpt-d", name: "D" }]);
        assert.equal(count(), "6", "no retry within 60 s of the failed refresh");
      } finally {
        Date.now = realNow;
      }
    }

    // Missing exe returns [] without spawning
    const missingCx = { ...cx, exe: () => path.join(cxTmp, "does-not-exist", "codex.cmd") };
    assert.deepEqual(await missingCx.models(), []);

    // Codex run() also merges req.env and built.env via spawnCodex (built.env wins on conflict)
    const cxEnvOut = path.join(cxTmp, "codex-env-out.txt");
    const cxEnvScript = path.join(cxTmp, "codex-env.cjs");
    writeFileSync(cxEnvScript, `require("node:fs").writeFileSync(${JSON.stringify(cxEnvOut)}, JSON.stringify({ r: process.env.X_REQ, b: process.env.X_BUILT, c: process.env.X_CONFLICT }), "utf8");\n`, "utf8");
    const fakeCxEnv = {
      ...cx,
      exe: () => process.execPath,
      buildArgs: () => ({ args: [cxEnvScript], outFile: cxEnvOut, env: { X_BUILT: "built", X_CONFLICT: "built-wins" } })
    };
    const cxEnvRun = fakeCxEnv.run({
      kind: "worker", model: "gpt-5.5", prompt: "x", cwd: cxTmp, permission: "edits", addDirs: [],
      env: { X_REQ: "req", X_CONFLICT: "req-loses" }
    } as never);
    assert.equal(await waitClose(cxEnvRun.child), 0);
    assert.deepEqual(JSON.parse((await cxEnvRun.result())!), { r: "req", b: "built", c: "built-wins" });
  } finally {
    rmSync(cxTmp, { recursive: true, force: true });
  }

  // Task 3 (opencode-any-manager): agy manager/interview buildArgs, parseAgyMcpList, agyInterviewResult, managerSetup, run()
  const { parseAgyMcpList, agyInterviewResult } = agyMod;
  assert.equal(typeof parseAgyMcpList, "function", "parseAgyMcpList must be exported from agy.ts");
  assert.equal(typeof agyInterviewResult, "function", "agyInterviewResult must be exported from agy.ts");

  // parseAgyMcpList
  assert.deepEqual(
    parseAgyMcpList("collab-Orchestrator  stdio  enabled   node C:/old/dist/index.js\n", "C:\\Users\\x\\My Projects\\AC\\dist\\index.js"),
    { state: "missing", legacy: ["collab-Orchestrator"] }
  );
  assert.deepEqual(
    parseAgyMcpList(
      "NAME  TYPE  STATUS  COMMAND\ncollab-Orchestrator  stdio  enabled   node C:/old/dist/index.js\n",
      "C:\\Users\\x\\My Projects\\AC\\dist\\index.js"
    ),
    { state: "missing", legacy: ["collab-Orchestrator"] }
  );
  const collabLine = "collab  stdio  enabled  C:\\Program Files\\nodejs\\node.exe C:/Users/x/My Projects/AC/dist/index.js\n";
  assert.deepEqual(
    parseAgyMcpList(collabLine, "C:\\Users\\x\\My Projects\\AC\\dist\\index.js"),
    { state: "ok", legacy: [] }
  );
  assert.deepEqual(
    parseAgyMcpList(collabLine, "c:/users/x/my projects/ac/dist/index.js"),
    { state: "ok", legacy: [] }
  );
  assert.deepEqual(
    parseAgyMcpList(collabLine, "C:\\Users\\other\\AC\\dist\\index.js"),
    { state: "stale", legacy: [] }
  );
  assert.deepEqual(
    parseAgyMcpList(
      `NAME  TYPE  STATUS  COMMAND\ncollab-Old  stdio  enabled  node C:/old/index.js\n${collabLine}`,
      "C:\\Users\\x\\My Projects\\AC\\dist\\index.js"
    ),
    { state: "ok", legacy: ["collab-Old"] }
  );
  assert.deepEqual(parseAgyMcpList("", "C:\\x\\dist\\index.js"), { state: "missing", legacy: [] });

  // managerSetup: only agy sets it; missing exe returns missing without spawning and rejects install
  assert.ok(agy.managerSetup, "agy must expose managerSetup");
  assert.equal(claude.managerSetup, undefined);
  assert.equal(codex.managerSetup, undefined);
  assert.equal(getEngine("opencode")!.managerSetup, undefined);
  const prevAgySetup = process.env.AGY_PATH;
  try {
    process.env.AGY_PATH = path.join(os.tmpdir(), `no-such-agy-setup-${process.pid}`, "agy.exe");
    assert.deepEqual(await agy.managerSetup!.status("C:\\x\\dist\\index.js"), { state: "missing", legacy: [] });
    await assert.rejects(() => agy.managerSetup!.install("C:\\x\\dist\\index.js"), /agy mcp add başarısız/);
  } finally {
    if (prevAgySetup === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = prevAgySetup;
  }

  // agy buildArgs: manager (full vs sandbox/edits) and interview (pure schemaFile, no --mode, --settings before -p)
  const agyMgrFull = agy.buildArgs({
    kind: "manager", model: "gemini-4-neon-high", prompt: "MGR", cwd: "C:\\w",
    permission: "full", addDirs: ["D:\\a", "D:\\b"], agySettings: "X:\\agy-manager-settings.json"
  });
  assert.deepEqual(agyMgrFull, {
    args: [
      "--model", "gemini-4-neon-high", "--dangerously-skip-permissions", "--print-timeout", `${RUN_TIMEOUT_S}s`,
      "--add-dir", "D:\\a", "--add-dir", "D:\\b", "--settings", "X:\\agy-manager-settings.json", "-p", "MGR"
    ]
  });
  const agyMgrSbx = agy.buildArgs({
    kind: "manager", model: "gemini-4-neon-high", prompt: "MGR", cwd: "C:\\w",
    permission: "sandbox", addDirs: ["D:\\a"], agySettings: "X:\\agy-manager-settings.json"
  });
  assert.deepEqual(agyMgrSbx, {
    args: [
      "--model", "gemini-4-neon-high", "--sandbox", "--print-timeout", `${RUN_TIMEOUT_S}s`,
      "--settings", "X:\\agy-manager-settings.json", "-p", "MGR"
    ]
  });
  const agyMgrEdits = agy.buildArgs({
    kind: "manager", model: "gemini-4-neon-high", prompt: "MGR", cwd: "C:\\w",
    permission: "edits", addDirs: ["D:\\a"], agySettings: "X:\\agy-manager-settings.json"
  });
  assert.deepEqual(agyMgrEdits, agyMgrSbx);
  assert.throws(() => agy.buildArgs({
    kind: "manager", model: "gemini-4-neon-high", prompt: "MGR", cwd: "C:\\w", permission: "sandbox", addDirs: []
  }));

  const agyIv = agy.buildArgs({
    kind: "interview", model: "gemini-4-neon-high", prompt: "IV", cwd: "C:\\w",
    permission: "edits", addDirs: [], schema: '{"type":"object"}', agySettings: "X:\\agy-interview-settings.json"
  });
  assert.ok(agyIv.schemaFile, "agy interview buildArgs must return schemaFile");
  assert.equal(path.dirname(agyIv.schemaFile!), path.join(COLLAB_DIR, "tmp"));
  assert.match(path.basename(agyIv.schemaFile!), /^agy-.*-schema\.json$/);
  assert.equal(existsSync(agyIv.schemaFile!), false, "agy interview buildArgs must be pure");
  assert.deepEqual(agyIv.args, [
    "--model", "gemini-4-neon-high", "--json-schema", agyIv.schemaFile!, "--output-format", "json",
    "--print-timeout", `${RUN_TIMEOUT_S}s`, "--settings", "X:\\agy-interview-settings.json", "-p", "IV"
  ]);
  assert.equal(agyIv.args.includes("--mode"), false);
  assert.ok(agyIv.args.indexOf("--settings") < agyIv.args.indexOf("-p"));
  assert.throws(() => agy.buildArgs({
    kind: "interview", model: "gemini-4-neon-high", prompt: "IV", cwd: "C:\\w", permission: "edits", addDirs: [], schema: "{}"
  }));

  // agyInterviewResult
  assert.equal(agyInterviewResult('{"status":"SUCCESS","response":"x","structured_output":{"a":1}}'), '{"a":1}');
  assert.equal(agyInterviewResult('{"status":"SUCCESS","response":"{\\"a\\":2}"}'), '{"a":2}');
  assert.equal(agyInterviewResult('{"status":"SUCCESS","response":"{\\"a\\":2}\\n"}'), '{"a":2}');
  assert.equal(agyInterviewResult('{"status":"SUCCESS","response":"   "}'), null);
  assert.equal(agyInterviewResult('{"status":"SUCCESS"}'), null);
  assert.equal(agyInterviewResult("not json"), null);

  // agy.run() interview: writes schemaFile, captures stdout separately, parses result, deletes schemaFile after close
  const agyIvTmp = mkdtempSync(path.join(os.tmpdir(), "agy-iv-smoke-"));
  try {
    const agyIvScript = path.join(agyIvTmp, "fake-agy-iv.mjs");
    writeFileSync(agyIvScript, [
      'import fs from "node:fs";',
      'const a = process.argv.slice(2);',
      'const sFile = a[a.indexOf("--json-schema") + 1];',
      'const prompt = a[a.indexOf("-p") + 1];',
      'const schema = JSON.parse(fs.readFileSync(sFile, "utf8"));',
      'process.stderr.write("stderr-noise\\n");',
      'if (prompt === "STRUCTURED") {',
      '  process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "ignored", structured_output: { kind: "ready", saw: schema.type } }));',
      '} else if (prompt === "RESPONSE-ONLY") {',
      '  process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "{\\"a\\":2}\\n" }));',
      '} else {',
      '  process.stdout.write("not json");',
      '}'
    ].join("\n"), "utf8");
    const createdSchemas: string[] = [];
    const fakeAgyIv = {
      ...agy,
      exe: () => process.execPath,
      buildArgs: (req: Parameters<typeof agy.buildArgs>[0]) => {
        const built = agy.buildArgs(req);
        const schemaFile = path.join(agyIvTmp, `agy-iv-${createdSchemas.length}-schema.json`);
        createdSchemas.push(schemaFile);
        const args = built.args.map(x => (x === built.schemaFile ? schemaFile : x));
        return { ...built, args: [agyIvScript, ...args], schemaFile };
      }
    };
    const r1 = fakeAgyIv.run({
      kind: "interview", model: "gemini-4-neon-high", prompt: "STRUCTURED", cwd: agyIvTmp,
      permission: "edits", addDirs: [], schema: '{"type":"object"}', agySettings: "X:\\iv.json"
    });
    assert.equal(await waitClose(r1.child), 0);
    assert.equal(await r1.result(), '{"kind":"ready","saw":"object"}');
    assert.ok(r1.read().includes("stderr-noise"), "read() keeps stderr for live view");
    assert.equal(existsSync(createdSchemas.at(-1)!), false, "agy interview schemaFile must be deleted after close");

    const r2 = fakeAgyIv.run({
      kind: "interview", model: "gemini-4-neon-high", prompt: "RESPONSE-ONLY", cwd: agyIvTmp,
      permission: "edits", addDirs: [], schema: "{}", agySettings: "X:\\iv.json"
    });
    assert.equal(await waitClose(r2.child), 0);
    assert.equal(await r2.result(), '{"a":2}');
    assert.equal(existsSync(createdSchemas.at(-1)!), false);

    const r3 = fakeAgyIv.run({
      kind: "interview", model: "gemini-4-neon-high", prompt: "BROKEN", cwd: agyIvTmp,
      permission: "edits", addDirs: [], schema: "{}", agySettings: "X:\\iv.json"
    });
    assert.equal(await waitClose(r3.child), 0);
    assert.equal(await r3.result(), null);
    assert.equal(existsSync(createdSchemas.at(-1)!), false);
  } finally {
    rmSync(agyIvTmp, { recursive: true, force: true });
  }

  console.error(`Engine adapter smoke passed (${golden.length} golden cases)`);
}

// Task 4: the manager runs on any registered engine that can manage
if (!process.argv.includes("--capture")) {
  const { getEngine, setEnginesForTest } = await import("../dist/engines/index.js");
  const { managerRoute } = await import("../dist/dispatcher.js");
  const { defaultSettings } = await import("../dist/store.js");
  const def = defaultSettings();
  assert.deepEqual(def.manager, { engine: "claude", model: "sonnet" });
  assert.deepEqual(def.team["1"], { engine: "agy", model: "gemini-4-hydrogen-low" });
  assert.deepEqual(def.team["2"], { engine: "agy", model: "gemini-4-hydrogen-medium" });
  assert.deepEqual(managerRoute({ manager: { engine: "claude", model: "opus-high" } }), { engine: "claude", model: "opus-high" });
  assert.throws(() => managerRoute({ manager: { engine: "ghost", model: "x" } }), /^Error: Üst ajan motoru kullanılamıyor: ghost$/);
  assert.deepEqual(managerRoute({ manager: { engine: "agy", model: "gemini-4-neon-high" } }), { engine: "agy", model: "gemini-4-neon-high" });
  try {
    setEnginesForTest([
      { ...getEngine("claude")!, id: "fake-mgr", label: "Fake" },
      { ...getEngine("agy")!, id: "no-mgr", label: "NoMgr", canManage: false }
    ]);
    assert.deepEqual(managerRoute({ manager: { engine: "fake-mgr", model: "m@high" } }), { engine: "fake-mgr", model: "m@high" });
    assert.throws(() => managerRoute({ manager: { engine: "no-mgr", model: "x" } }), /Üst ajan motoru kullanılamıyor: no-mgr/);
  } finally {
    setEnginesForTest(null);
  }
  console.error("Manager engine routing smoke passed");

  // Task 4 (opencode-any-manager): collabEnv, managerSetupError, managerSandboxNote, agy manager/interview engineArgs
  const { collabEnv, managerSetupError, managerSandboxNote, engineArgs } = await import("../dist/dispatcher.js");
  const { COLLAB_DIR } = await import("../dist/store.js");

  assert.deepEqual(
    collabEnv({ role: "worker", agent: "gemini-x" }),
    { COLLAB_DIR, AGENT_NAME: "gemini-x", ROLE: "worker" }
  );
  assert.deepEqual(
    collabEnv({ role: "manager", agent: "manager", project: "p", chat: true }),
    { COLLAB_DIR, AGENT_NAME: "manager", ROLE: "manager", COLLAB_PROJECT: "p", COLLAB_CHAT: "1" }
  );
  assert.deepEqual(
    collabEnv({ role: "manager", agent: "manager", project: "", chat: false }),
    { COLLAB_DIR, AGENT_NAME: "manager", ROLE: "manager" }
  );
  assert.deepEqual(
    collabEnv({ role: "manager", agent: "manager", project: "p", run: "review" }),
    { COLLAB_DIR, AGENT_NAME: "manager", ROLE: "manager", COLLAB_PROJECT: "p", COLLAB_RUN: "review" }
  );

  const expectedIndexJs = fileURLToPath(new URL("../dist/index.js", import.meta.url));
  const seenIndexPaths: string[] = [];
  const claudeBase = getEngine("claude")!;
  try {
    setEnginesForTest([
      {
        ...claudeBase,
        id: "fake-missing",
        label: "Antigravity",
        managerSetup: {
          status: async (idx: string) => { seenIndexPaths.push(idx); return { state: "missing", legacy: [] }; },
          install: async () => undefined
        }
      },
      {
        ...claudeBase,
        id: "fake-stale",
        label: "FakeStale",
        managerSetup: {
          status: async (idx: string) => { seenIndexPaths.push(idx); return { state: "stale", legacy: ["collab-Old"] }; },
          install: async () => undefined
        }
      },
      {
        ...claudeBase,
        id: "fake-ok",
        label: "FakeOk",
        managerSetup: {
          status: async (idx: string) => { seenIndexPaths.push(idx); return { state: "ok", legacy: [] }; },
          install: async () => undefined
        }
      },
      { ...claudeBase, id: "fake-no-setup", label: "Plain", managerSetup: undefined }
    ]);
    assert.equal(
      await managerSetupError("fake-missing"),
      "Antigravity üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla."
    );
    assert.equal(
      await managerSetupError("fake-stale"),
      "FakeStale üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla."
    );
    assert.equal(await managerSetupError("fake-ok"), null);
    assert.equal(await managerSetupError("fake-no-setup"), null);
    assert.equal(await managerSetupError("unknown-engine"), null);
    assert.deepEqual(seenIndexPaths, [expectedIndexJs, expectedIndexJs, expectedIndexJs]);
  } finally {
    setEnginesForTest(null);
  }

  const sbxNote = managerSandboxNote(["C:\\p"]);
  assert.ok(sbxNote.includes("C:\\p"), `managerSandboxNote must include dir: ${sbxNote}`);
  assert.ok(sbxNote.includes("git -C"), `managerSandboxNote must include git -C: ${sbxNote}`);
  const sbxNoteMulti = managerSandboxNote(["C:\\p1", "C:\\p2", "C:\\p1"]);
  assert.ok(sbxNoteMulti.includes("C:\\p1") && sbxNoteMulti.includes("C:\\p2"));
  assert.equal(sbxNoteMulti.indexOf("C:\\p1"), sbxNoteMulti.lastIndexOf("C:\\p1"), "duplicate dirs should be deduplicated");
  assert.ok(managerSandboxNote(["rel-sub"]).includes(path.resolve("rel-sub")), "dirs must be formatted as absolute paths");

  // buildRunRequest passes agySettings through for manager and interview runs
  const agyMgrArgsSbx = engineArgs(
    { engine: "agy", model: "gemini-4-neon-high" }, "MGR", "sandbox",
    { mcpConfig: "M:\\m.json", addDirs: ["D:\\a"], commands: ["git"] }, [], undefined, "X:\\agy-manager-settings.json"
  );
  assert.ok(agyMgrArgsSbx.args.includes("--sandbox") && agyMgrArgsSbx.args.includes("--settings") && agyMgrArgsSbx.args.includes("X:\\agy-manager-settings.json"));
  assert.equal(agyMgrArgsSbx.args.includes("--add-dir"), false);

  const agyMgrArgsFull = engineArgs(
    { engine: "agy", model: "gemini-4-neon-high" }, "MGR", "full",
    { mcpConfig: "M:\\m.json", addDirs: ["D:\\a"], commands: ["git"] }, [], undefined, "X:\\agy-manager-settings.json"
  );
  assert.ok(agyMgrArgsFull.args.includes("--dangerously-skip-permissions") && agyMgrArgsFull.args.includes("--add-dir") && agyMgrArgsFull.args.includes("D:\\a") && agyMgrArgsFull.args.includes("X:\\agy-manager-settings.json"));

  const agyIvArgs = engineArgs(
    { engine: "agy", model: "gemini-4-neon-high" }, "IV", "edits",
    undefined, [], undefined, "X:\\agy-interview-settings.json", { schema: "{}" }
  );
  assert.ok(agyIvArgs.args.includes("--json-schema") && agyIvArgs.args.includes("--settings") && agyIvArgs.args.includes("X:\\agy-interview-settings.json"));
}

// Task 6: engine status (60 s cache) and login windows; fake engines and a fake launcher, nothing is opened
if (!process.argv.includes("--capture")) {
  const { getEngine, setEnginesForTest } = await import("../dist/engines/index.js");
  const { parseClaudeStatus } = await import("../dist/engines/claude.js");
  const { parseAgyStatus } = await import("../dist/engines/agy.js");
  const { consoleCommand, engineStatus, setLoginLauncherForTest, startLogin } = await import("../dist/engines/status.js");

  // import-cycle guard: every module must load when it is the FIRST import of a fresh process
  const { execFileSync } = await import("node:child_process");
  for (const rel of ["engines/index", "engines/claude", "engines/agy", "engines/codex", "engines/opencode", "engines/status", "engines/spawn", "models", "context7"]) {
    const url = new URL(`../dist/${rel}.js`, import.meta.url).href;
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)})`], { stdio: "pipe" }),
      `dist/${rel}.js must load first without an import cycle error`);
  }

  // status parsers: detail never comes from CLI output
  assert.deepEqual(parseClaudeStatus(0, '{"loggedIn":true,"email":"a@b.c"}'), { state: "ready" });
  assert.deepEqual(parseClaudeStatus(0, '{"loggedIn":false}'), { state: "logged-out" });
  assert.deepEqual(parseClaudeStatus(1, '{"loggedIn":true}'), { state: "logged-out" });
  assert.deepEqual(parseClaudeStatus(0, "not json"), { state: "logged-out" });
  assert.deepEqual(parseClaudeStatus(null, "", "ENOENT"), { state: "missing" });
  assert.deepEqual(parseAgyStatus(0, "gemini-x\tGemini X\n"), { state: "ready" });
  assert.deepEqual(parseAgyStatus(0, "Please sign in\n"), { state: "logged-out" });
  assert.deepEqual(parseAgyStatus(1, "gemini-x\tGemini X\n"), { state: "logged-out" });
  assert.deepEqual(parseAgyStatus(null, "", "ENOENT"), { state: "missing" });

  // status() of a tool that is not installed: "missing" (the exe does not exist, so no process starts)
  const prev = { c: process.env.CLAUDE_PATH, a: process.env.AGY_PATH };
  const gone = path.join(os.tmpdir(), `no-such-dir-${process.pid}`);
  try {
    process.env.CLAUDE_PATH = path.join(gone, "claude.exe");
    process.env.AGY_PATH = path.join(gone, "agy.exe");
    assert.deepEqual(await getEngine("claude")!.status(), { state: "missing" });
    assert.deepEqual(await getEngine("agy")!.status(), { state: "missing" });
  } finally {
    if (prev.c === undefined) delete process.env.CLAUDE_PATH; else process.env.CLAUDE_PATH = prev.c;
    if (prev.a === undefined) delete process.env.AGY_PATH; else process.env.AGY_PATH = prev.a;
  }

  if (process.platform === "win32") {
    const q = (t: string) => `"${t}"`;
    const head = ["/d", "/c", "start", '"AgentCommander giriş"', "/wait"];
    // an .exe with spaces in its path runs as is
    assert.deepEqual(consoleCommand("C:\\p q\\claude.exe", ["auth", "login"]), {
      cmd: "cmd.exe", args: [...head, '"C:\\p q\\claude.exe"', "auth", "login"]
    });
    // a .cmd shim with a package entry runs as node + that entry, so the window closes when the login ends
    const shimDir = path.join(os.tmpdir(), `shim dir-${process.pid}`);
    const js = path.join(shimDir, "node_modules", "@openai", "codex", "bin", "codex.js");
    mkdirSync(path.dirname(js), { recursive: true });
    writeFileSync(js, "");
    try {
      assert.deepEqual(consoleCommand(path.join(shimDir, "codex.cmd"), ["login"]), {
        cmd: "cmd.exe", args: [...head, q(process.execPath), q(js), "login"]
      });
    } finally {
      rmSync(shimDir, { recursive: true, force: true });
    }
    // a shim without an entry stays as it is
    assert.deepEqual(consoleCommand("C:\\p q\\codex.cmd", ["login"]), {
      cmd: "cmd.exe", args: [...head, '"C:\\p q\\codex.cmd"', "login"]
    });
  }

  let calls = 0;
  const base = getEngine("claude")!;
  const fake = { ...base, id: "fake-login", status: async () => { calls++; return { state: "ready" as const }; } };
  const fakeMissing = { ...base, id: "fake-missing", status: async () => ({ state: "missing" as const }) };
  const opened: { exe: string; args: string[]; end: () => void }[] = [];
  try {
    setEnginesForTest([fake, fakeMissing]);
    setLoginLauncherForTest((exe, args, end) => { opened.push({ exe, args, end }); });

    // 60 s cache; force bypasses it
    assert.deepEqual(await engineStatus("fake-login"), { state: "ready" });
    await engineStatus("fake-login");
    assert.equal(calls, 1, "second read within 60 s comes from the cache");
    await engineStatus("fake-login", true);
    assert.equal(calls, 2, "force bypasses the cache");
    assert.deepEqual(await engineStatus("ghost"), { state: "missing" });

    // one login window per engine; freed when its process ends
    assert.equal(await startLogin("fake-login"), "started");
    assert.equal(opened.length, 1);
    assert.equal(opened[0]!.exe, base.exe());
    assert.deepEqual(opened[0]!.args, ["auth", "login"]);
    assert.equal(await startLogin("fake-login"), "busy");
    assert.equal(opened.length, 1);
    const during = calls;
    await engineStatus("fake-login");
    assert.equal(calls, during + 1, "status is not cached while the login window is open");
    opened[0]!.end();
    opened[0]!.end(); // a second end (exit after error) is harmless
    assert.equal(await startLogin("fake-login"), "started");
    assert.equal(opened.length, 2);

    assert.equal(await startLogin("fake-missing"), "missing");
    assert.equal(await startLogin("fake-missing"), "missing", "a missing tool does not leave the slot busy");
    assert.equal(await startLogin("ghost"), "unknown");
    assert.equal(opened.length, 2);

    // a status() that rejects resolves to a status and is not cached as a rejection
    let boom = 0;
    const failing = { ...base, id: "fake-fail", exe: () => "tool-on-path", status: async (): Promise<never> => { boom++; throw new Error("boom"); } };
    const failingGone = { ...base, id: "fake-fail-gone", exe: () => path.join(gone, "x.exe"), status: async (): Promise<never> => { throw new Error("boom"); } };
    setEnginesForTest([failing, failingGone]);
    assert.deepEqual(await engineStatus("fake-fail"), { state: "logged-out" });
    assert.deepEqual(await engineStatus("fake-fail-gone"), { state: "missing" });
    await engineStatus("fake-fail");
    assert.equal(boom, 1, "the failed result is cached as a plain status");
  } finally {
    setEnginesForTest(null);
    setLoginLauncherForTest(null);
  }
  console.error("Engine status and login smoke passed");
}
