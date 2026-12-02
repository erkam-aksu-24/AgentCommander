/**
 * Engine adapter smoke tests and golden CLI-arg capture.
 *  - Capture (against unchanged engineArgs): npx tsx scripts/engines-smoke.ts --capture
 *  - Verify (also imported by scripts/smoke.ts): npx tsx scripts/engines-smoke.ts
 */
import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  const { getEngine, listEngines, setEnginesForTest } = await import("../dist/engines/index.js");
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

  // EngineInfo metadata
  assert.equal(claude.label, "Claude Code");
  assert.deepEqual(claude.efforts, ["low", "medium", "high", "xhigh", "max"]);
  assert.equal(claude.effortSep, "-");
  assert.equal(claude.canManage, true);
  assert.equal(claude.mcp, true);
  assert.deepEqual(claude.permissions, ["edits", "full"]);
  assert.equal(claude.installHint, "https://claude.com/claude-code");

  assert.equal(agy.label, "Antigravity");
  assert.deepEqual(agy.efforts, []);
  assert.equal(agy.effortSep, null);
  assert.equal(agy.canManage, false);
  assert.equal(agy.mcp, true);
  assert.deepEqual(agy.permissions, ["edits", "sandbox", "full"]);
  assert.equal(agy.installHint, "Antigravity'yi kurun: https://antigravity.google");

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

  // stubbed methods throw "not implemented"
  const dummyReq = { kind: "worker" as const, model: "sonnet", prompt: "x", cwd: "", permission: "edits" as const, addDirs: [] };
  for (const e of [claude, agy]) {
    assert.throws(() => e.run(dummyReq), /not implemented/);
    await assert.rejects(() => e.status(), /not implemented/);
    assert.throws(() => e.loginCommand(), /not implemented/);
  }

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
  assert.equal(fallback.model, "gemini-3.8-flash-high");

  // validModel checks MODEL_ID_RE first, then delegates to the registered engine adapter
  assert.equal(validModel("claude", "opus-high", known), true);
  assert.equal(validModel("claude", "nope", known), false);
  assert.equal(validModel("agy", "gemini-4-neon-high", known), true);
  assert.equal(validModel("agy", "other-id", known), false);
  assert.equal(validModel("agy", "other-id", {}), true);                    // empty agy list keeps accepting any valid id
  assert.equal(validModel("agy", "bad id", {}), false);                     // MODEL_ID_RE fails first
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

  console.error(`Engine adapter smoke passed (${golden.length} golden cases)`);
}
