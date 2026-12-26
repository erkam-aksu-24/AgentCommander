/**
 * Self-check: starts TWO server processes (claude-code + antigravity) on one shared dir
 * and verifies they really share state. Run: npm run build && npm run smoke
 */
import { strict as assert } from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-smoke-"));
const noTools = path.join(dir, "no-tools");

async function connect(agent: string, role = "peer", extraEnv: Record<string, string> = {}): Promise<Client> {
  const c = new Client({ name: `smoke-${agent}`, version: "1.0.0" });
  await c.connect(new StdioClientTransport({
    command: "node", args: ["dist/index.js"],
    env: {
      ...getDefaultEnvironment(), COLLAB_DIR: dir, AGENT_NAME: agent, ROLE: role,
      CLAUDE_PATH: path.join(noTools, "claude.exe"),
      AGY_PATH: path.join(noTools, "agy.exe"),
      CODEX_PATH: path.join(noTools, "codex.cmd"),
      OPENCODE_PATH: path.join(noTools, "opencode.exe"),
      ...extraEnv
    }
  }));
  return c;
}
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await c.callTool({ name, arguments: args });
  const t = (r.content as { text: string }[])[0]!.text;
  return { isError: !!r.isError, t };
};

const cc = await connect("claude-code");
const ag = await connect("antigravity", "worker");

const { tools } = await cc.listTools();
assert.equal(tools.length, 16, "expected 16 tools");

// messaging
await call(cc, "collab_send_message", { to: "antigravity", text: "hello from claude" });
let r = await call(ag, "collab_read_messages");
assert.match(r.t, /hello from claude/);
r = await call(ag, "collab_read_messages");
assert.match(r.t, /No unread/);

// tasks + claim exclusivity
await call(cc, "collab_create_task", { title: "Build UI" });
r = await call(ag, "collab_update_task", { id: 1, claim: true });
assert.ok(!r.isError);
r = await call(cc, "collab_update_task", { id: 1, claim: true });
assert.ok(r.isError && /already owned by antigravity/.test(r.t));

// worker cannot mark done; review flow
r = await call(ag, "collab_update_task", { id: 1, status: "done" });
assert.ok(r.isError && /review/.test(r.t));
r = await call(ag, "collab_update_task", { id: 1, status: "review", note: "ready" });
assert.ok(!r.isError);

// wait_for_work: returns immediately when work exists, times out otherwise
await call(cc, "collab_send_message", { to: "antigravity", text: "ping" });
r = await call(ag, "collab_wait_for_work", { timeout_seconds: 5 });
assert.match(r.t, /ping/);
await call(ag, "collab_read_messages");
const t0 = Date.now();
r = await call(ag, "collab_wait_for_work", { timeout_seconds: 2 });
assert.match(r.t, /Nothing new/);
assert.ok(Date.now() - t0 >= 1500, "should have waited");

// notes
await call(cc, "collab_write_note", { key: "plan", content: "step 1" });
await call(ag, "collab_write_note", { key: "plan", content: "step 2", append: true });
r = await call(cc, "collab_read_note", { key: "plan" });
assert.match(r.t, /step 1\nstep 2/);

// locks
r = await call(cc, "collab_lock_file", { action: "acquire", path: "src/a.ts" });
assert.ok(!r.isError);
r = await call(ag, "collab_lock_file", { action: "acquire", path: "src\\a.ts" });
assert.ok(r.isError && /locked by claude-code/.test(r.t));

// model routing: list models, difficulty on tasks, unknown model rejected
r = await call(cc, "collab_list_models");
if (r.isError) console.error("note: agy not available here, skipping model checks:", r.t.slice(0, 80));
else {
  assert.match(r.t, /# Team/);
  assert.match(r.t, /Level 1 \(Çok basit\)/);
  assert.match(r.t, /claude:haiku/);
}
r = await call(cc, "collab_list_models", { engine: "claude" });
assert.ok(!r.isError && /claude:haiku/.test(r.t) && !/# Team/.test(r.t), "collab_list_models engine=claude: " + r.t);
r = await call(cc, "collab_list_models", { engine: "nope" });
assert.ok(r.isError && /claude/.test(r.t) && /agy/.test(r.t) && /codex/.test(r.t) && /opencode/.test(r.t), "unknown engine rejected: " + r.t);
r = await call(cc, "collab_create_task", { title: "Tiny edit", level: 2, priority: "low" });
assert.ok(!r.isError && /level: 2/.test(r.t), "level should be stored: " + r.t);
r = await call(cc, "collab_create_task", { title: "Second", level: 3, dependsOn: [999] });
assert.ok(r.isError && /unknown task id/.test(r.t), "unknown dependency must be rejected: " + r.t);
r = await call(cc, "collab_create_task", { title: "Bad model", model: "definitely-not-a-model" });
assert.ok(r.isError, "unqualified/unknown model must be rejected");
r = await call(cc, "collab_create_task", { title: "Claude job", level: 1, model: "claude:haiku" });
assert.ok(!r.isError && /model: claude:haiku/.test(r.t), "claude model override: " + r.t);
r = await call(cc, "collab_update_task", { id: 3, level: 4 });
assert.ok(!r.isError && /level: 4/.test(r.t), "update level: " + r.t);

// skill library: search, attach to a task, worker prompt gets only attached skills within budget
process.env.COLLAB_DIR = dir;
const { saveSkill, loadWorkerSkills } = await import("../dist/skills.js");
const loadSkillsForTask = async (s: Parameters<typeof loadWorkerSkills>[0], t: Parameters<typeof loadWorkerSkills>[1], lv?: number) => (await loadWorkerSkills(s, t, lv)).inline;
const { read, write, queueAppend } = await import("../dist/db/tx.js");
const readState = () => read(st => st.snapshot({ messages: 1e9, runs: 1e9 }));
await saveSkill("smoke", { name: "ui-design", content: "Use an 8px grid.", description: "UI design guidance", source: "test", global: false });
await saveSkill("smoke", { name: "huge-global", content: "x".repeat(40_000), description: "big", source: "test", global: true });
r = await call(cc, "collab_list_skills", { query: "design" });
assert.ok(!r.isError && /ui-design/.test(r.t), "list_skills should find ui-design: " + r.t);
r = await call(cc, "collab_list_skills", { query: "zzz-nothing" });
assert.match(r.t, /No skill matches/);
r = await call(cc, "collab_create_task", { title: "UI job", level: 2, skills: ["ui-design"] });
assert.ok(!r.isError, "create with skills: " + r.t);
r = await call(cc, "collab_create_task", { title: "Bad skill", skills: ["does-not-exist"] });
assert.ok(r.isError && /Unknown skill/.test(r.t), "unknown skill must be rejected: " + r.t);
const st2 = await readState();
const uiTask = st2.tasks.find(x => x.title === "UI job")!;
const loaded = await loadSkillsForTask(st2, uiTask);
assert.ok(loaded[0]!.name === "ui-design" && /8px grid/.test(loaded[0]!.content), "task skill comes first");
assert.ok(loaded.reduce((n, k) => n + k.content.length, 0) <= 12_000 + 100, "skill text must respect the prompt budget");
assert.equal(Object.values(st2.skills).some(k => k.content !== undefined), false, "state must hold metadata only");
// skills bound to an agent: a level's workers and the manager
const { loadSkillsForManager } = await import("../dist/skills.js");
await saveSkill("smoke", { name: "lvl4-skill", content: "LEVEL4 RULE", description: "d", source: "t", global: false });
await saveSkill("smoke", { name: "mgr-skill", content: "MANAGER RULE", description: "d", source: "t", global: false });
await write("smoke", undefined, st => {
  const k4 = st.skills.get("lvl4-skill")!; k4.levels = [4]; st.skills.put("lvl4-skill", k4);
  const km = st.skills.get("mgr-skill")!; km.manager = true; st.skills.put("mgr-skill", km);
});
await saveSkill("smoke", { name: "lvl4-skill", content: "LEVEL4 RULE v2", description: "d", source: "t", global: false }); // re-saving must keep the targets
const st3 = await readState();
assert.deepEqual(st3.skills["lvl4-skill"]!.levels, [4], "re-saving a skill must keep its level targets");
assert.equal(st3.skills["mgr-skill"]!.manager, true, "re-saving must keep the manager target");
const l4 = await loadSkillsForTask(st3, { ...uiTask, skills: undefined }, 4);
const l3 = await loadSkillsForTask(st3, { ...uiTask, skills: undefined }, 3);
assert.ok(l4.some(k => k.name === "lvl4-skill" && /v2/.test(k.content)), "level 4 workers get the level-4 skill");
assert.ok(!l3.some(k => k.name === "lvl4-skill"), "level 3 workers must not get the level-4 skill");
assert.equal(l4[0]!.name, "lvl4-skill", "level skills come before global ones");
const mg = await loadSkillsForManager(st3);
assert.equal(mg[0]!.name, "mgr-skill", "manager skills come first");
assert.ok(mg.reduce((n, k) => n + k.content.length, 0) <= 8_100, "manager skill text respects its budget");

// teams: start order, bridge, many team skills as an index, task team via MCP
const { startCycle, teamWaiting, peersOf, bridgeOwner, readBridge, appendChannel, channelSince } = await import("../dist/teams.js");
const { workerPrompt } = await import("../dist/prompts.js");
const designNames = Array.from({ length: 35 }, (_, i) => `team-design-${i}`);
for (const n of designNames) await saveSkill("smoke", { name: n, content: `RULE ${n} ` + "y".repeat(3000), description: `design skill number ${n}`, source: "t", global: false });
const now0 = new Date().toISOString();
await write("smoke", undefined, st => {
  st.teams.put("backend", { name: "backend", skills: [], startAfter: [], talksTo: ["frontend"], ownsApi: true, createdAt: now0 });
  st.teams.put("frontend", { name: "frontend", skills: designNames, startAfter: ["backend"], talksTo: [], instructions: "FRONTEND-STYLE", createdAt: now0 });
});
assert.ok(startCycle((await readState()).teams, "backend", ["frontend"]), "backend waiting for frontend would be a cycle");
assert.ok(!startCycle((await readState()).teams, "reports", ["frontend"]), "a new team may wait for frontend");
r = await call(cc, "collab_create_task", { title: "API job", team: "backend", level: 2 });
assert.ok(!r.isError, "create with team: " + r.t);
r = await call(cc, "collab_create_task", { title: "UI screens", team: "frontend", level: 2 });
r = await call(cc, "collab_create_task", { title: "Ghost", team: "nope" });
assert.ok(r.isError && /Unknown team/.test(r.t), "unknown team must be rejected");
let st4 = await readState();
const apiT = st4.tasks.find(x => x.title === "API job")!, uiT = st4.tasks.find(x => x.title === "UI screens")!;
assert.equal(apiT.team, "backend");
assert.deepEqual(teamWaiting(st4, apiT), [], "backend has nothing to wait for");
assert.deepEqual(teamWaiting(st4, uiT), ["backend"], "frontend waits while backend has open tasks");
await write("smoke", undefined, st => { st.tasks.update(apiT.id, { status: "done" }); });
st4 = await readState();
assert.deepEqual(teamWaiting(st4, uiT), [], "frontend may start once backend is done");
assert.deepEqual(peersOf(st4, "frontend"), ["backend"], "talksTo works in both directions");
assert.equal(bridgeOwner(st4, "frontend", "backend"), "backend");
const ws2 = await loadWorkerSkills(st4, uiT, 2);
assert.ok(ws2.inline.reduce((n, k) => n + k.content.length, 0) <= 12_100, "inline skills respect the budget");
assert.equal(ws2.index.length, 35, "all 35 team skills reach the worker as an index: " + ws2.index.length);
await appendChannel("backend", "frontend", "backend · task #1", "POST /login returns {token}");
const bv = await readBridge("frontend", "backend");
assert.match(bv.channel, /POST \/login/);
assert.ok((await channelSince("frontend", "backend", 0)).includes("POST /login"));
const prompt = workerPrompt("w", uiT, "C:\\work", ws2.inline, "", undefined, "en", false,
  { team: st4.teams["frontend"]!, index: ws2.index, skillsDir: "C:\\skills", bridges: [{ peer: "backend", dir: bv.dir, owner: "backend", api: bv.api, channel: bv.channel }] });
assert.match(prompt, /FRONTEND-STYLE/); assert.match(prompt, /team-design-0\.md/); assert.match(prompt, /Do NOT edit it/); assert.match(prompt, /POST \/login/);
assert.ok(prompt.indexOf("UI screens") < prompt.indexOf("Do NOT edit it"), "the task comes before the bridge text");
assert.ok(prompt.length < 28_100, "prompt stays under the command-line cap: " + prompt.length);


// manager memory note (/compact): shown in every manager prompt; empty notes add nothing
const { memoryBlock, chatPrompt: chatP, triagePrompt: triP, planPrompt: planP, reviewPrompt: revP } = await import("../dist/prompts.js");
assert.match(memoryBlock("KEEP-THIS-DECISION"), /KEEP-THIS-DECISION/);
assert.equal(memoryBlock("   "), "");
const memSettings = (await readState()).settings;
assert.match(chatP(["hi"], [], [], memSettings, {}, [], {}, "MEM-IN-CHAT"), /MEM-IN-CHAT/);
assert.match(triP([], memSettings, {}, {}, "MEM-IN-TRIAGE"), /MEM-IN-TRIAGE/);
assert.match(revP([], memSettings, {}, [], [], {}, "MEM-IN-REVIEW"), /MEM-IN-REVIEW/);
assert.match(planP({ name: "p", path: "C:\\p", git: false }, [], memSettings, 0, [], [], {}, "MEM-IN-PLAN"), /MEM-IN-PLAN/);
assert.ok(!/## Memory/.test(chatP(["hi"], [], [], memSettings, {}, [], {}, "")), "no memory section without a note");

// /<skill-name> in the message box: the invoked skill text reaches the manager prompt (and only then)
const { invokedSkillsBlock } = await import("../dist/prompts.js");
assert.equal(invokedSkillsBlock([], "skills-dir"), "");
const invBlock = invokedSkillsBlock([{ name: "my-skill", content: "RULE-FROM-SKILL" }], "skills-dir");
assert.ok(invBlock.includes("### /my-skill") && invBlock.includes("RULE-FROM-SKILL") && invBlock.includes("attach the skill to the tasks"), "invoked block content");
assert.ok(chatP(["/my-skill do it"], [], [], memSettings, {}, [], {}, "", invBlock).includes("RULE-FROM-SKILL"), "skill text reaches the chat prompt");
assert.ok(!chatP(["plain"], [], [], memSettings, {}, [], {}, "", "").includes("RULE-FROM-SKILL"), "no skill text without an invocation");

// sandbox rules for agy workers: package-manager hosts and folders open, a neutral cwd, rules written to a session-only settings file
const { defaultSandboxRules, prepareAgySettings, neutralCwd, SANDBOX_HOSTS } = await import("../dist/sandbox.js");
const sbxRules = defaultSandboxRules();
assert.ok(sbxRules.includes("read_url(api.nuget.org)") && sbxRules.includes("read_url(registry.npmjs.org)"), "NuGet and npm hosts are open by default");
assert.ok(sbxRules.some(x => x.startsWith("write_file(") && x.includes(".nuget")), ".nuget is writable");
assert.ok(sbxRules.some(x => x.startsWith("write_file(") && x.includes(".templateengine")), "dotnet new templates folder is writable");
assert.ok(sbxRules.some(x => x.startsWith("read_file(") && x.includes("NuGet")), "NuGet.Config is readable");
assert.ok(SANDBOX_HOSTS.length >= 8);
assert.equal(await prepareAgySettings({ sandbox: false, context7: false }), undefined, "no settings file when nothing needs granting");
const sbxFile = await prepareAgySettings({ sandbox: true, context7: true, extra: ["write_file(X:/work)", "  ", "read_url(example.com)"] });
assert.equal(path.basename(sbxFile!), "agy-sandbox-settings.json");
const sbxJson = JSON.parse((await import("node:fs")).readFileSync(sbxFile!, "utf8")) as { permissions: { allow?: string[]; deny?: string[] } };
assert.ok(sbxJson.permissions.allow!.includes("mcp(context7/*)") && sbxJson.permissions.allow!.includes("write_file(X:/work)") && sbxJson.permissions.allow!.includes("read_url(example.com)"), "extra and context7 rules are merged");
assert.ok(!sbxJson.permissions.allow!.includes(""), "blank extra rules are dropped");
assert.equal(sbxJson.permissions.deny, undefined);
const sesFile = await prepareAgySettings({ sandbox: false, context7: true });
assert.equal(path.basename(sesFile!), "agy-session-settings.json");
assert.deepEqual(JSON.parse(readFileSync(sesFile!, "utf8")), { permissions: { allow: ["mcp(context7/*)"] } });
const fullFile = await prepareAgySettings({ sandbox: false, context7: false, full: true });
assert.ok(fullFile, "full worker gets a settings file");
assert.equal(path.basename(fullFile!), "agy-full-settings.json");
assert.deepEqual(JSON.parse(readFileSync(fullFile!, "utf8")), { permissions: { deny: ["mcp(collab/*)"] } });
const fullCtx7File = await prepareAgySettings({ sandbox: false, context7: true, full: true });
assert.equal(path.basename(fullCtx7File!), "agy-full-settings.json");
assert.deepEqual(JSON.parse(readFileSync(fullCtx7File!, "utf8")), { permissions: { allow: ["mcp(context7/*)"], deny: ["mcp(collab/*)"] } });
const mgrFile = await prepareAgySettings({ sandbox: false, context7: false, manager: true });
assert.ok(mgrFile, "manager gets a settings file");
assert.equal(path.basename(mgrFile!), "agy-manager-settings.json");
assert.deepEqual(JSON.parse(readFileSync(mgrFile!, "utf8")), { permissions: { allow: ["mcp(collab/*)"] } });
const mgrSbxFile = await prepareAgySettings({ sandbox: true, context7: true, manager: true, extra: ["write_file(X:/proj)"] });
assert.equal(path.basename(mgrSbxFile!), "agy-manager-settings.json");
const mgrSbxJson = JSON.parse(readFileSync(mgrSbxFile!, "utf8")) as { permissions: { allow?: string[]; deny?: string[] } };
assert.ok(mgrSbxJson.permissions.allow!.includes("mcp(collab/*)") && mgrSbxJson.permissions.allow!.includes("mcp(context7/*)") && mgrSbxJson.permissions.allow!.includes("write_file(X:/proj)"));
assert.equal(mgrSbxJson.permissions.deny, undefined);
const ivFile = await prepareAgySettings({ sandbox: false, context7: false, interview: true });
assert.ok(ivFile, "interview gets a settings file");
assert.equal(path.basename(ivFile!), "agy-interview-settings.json");
assert.deepEqual(JSON.parse(readFileSync(ivFile!, "utf8")), { permissions: { deny: ["write_file(*)", "command(*)", "mcp(collab/*)"] } });
// worker flag: explicit deny mcp(collab/*) in every worker mode, no duplicates, filename priority full > sandbox > worker > session
const wkFile = await prepareAgySettings({ sandbox: false, context7: false, worker: true });
assert.ok(wkFile, "worker gets a settings file");
assert.equal(path.basename(wkFile!), "agy-worker-settings.json");
assert.deepEqual(JSON.parse(readFileSync(wkFile!, "utf8")), { permissions: { deny: ["mcp(collab/*)"] } });
const wkSbxFile = await prepareAgySettings({ sandbox: true, context7: false, worker: true });
assert.equal(path.basename(wkSbxFile!), "agy-sandbox-settings.json");
assert.deepEqual(JSON.parse(readFileSync(wkSbxFile!, "utf8")), { permissions: { allow: defaultSandboxRules(), deny: ["mcp(collab/*)"] } });
const wkFullFile = await prepareAgySettings({ sandbox: false, context7: false, full: true, worker: true });
assert.equal(path.basename(wkFullFile!), "agy-full-settings.json");
assert.deepEqual(JSON.parse(readFileSync(wkFullFile!, "utf8")), { permissions: { deny: ["mcp(collab/*)"] } });
const wkCtx7File = await prepareAgySettings({ sandbox: false, context7: true, worker: true });
assert.equal(path.basename(wkCtx7File!), "agy-worker-settings.json");
assert.deepEqual(JSON.parse(readFileSync(wkCtx7File!, "utf8")), { permissions: { allow: ["mcp(context7/*)"], deny: ["mcp(collab/*)"] } });
assert.ok((await import("node:fs")).existsSync(await neutralCwd()), "neutral cwd exists");
const { workerPrompt: wp2 } = await import("../dist/prompts.js");
const sbxTask = (await readState()).tasks[0]!;
assert.ok(wp2("w", sbxTask, "C:/w", [], "", undefined, "en", false, undefined, true).includes("neutral read-only folder"), "sandbox workers are told to use absolute paths");
assert.ok(!wp2("w", sbxTask, "C:/w", [], "", undefined, "en", false, undefined, false).includes("neutral read-only folder"), "other modes do not get the sandbox note");

// Claude Code skill sync: discovery from ~/.claude/skills, installed plugins and desktop-synced plugins (against a fake home)
const { discoverClaudeSkills } = await import("../dist/skillsync.js");
const fsx = await import("node:fs");
const fakeHome = path.join(dir, "fake-home");
const put = (rel: string, text: string) => { const p = path.join(fakeHome, rel); fsx.mkdirSync(path.dirname(p), { recursive: true }); fsx.writeFileSync(p, text); };
put(".claude/skills/my-skill/SKILL.md", "---\r\nname: my-skill\r\ndescription: Does a thing\r\n---\r\nSee [more](references/extra.md) and `references/extra.md`.\r\n");
put(".claude/skills/my-skill/references/extra.md", "# Extra\nbody\n");
put(".claude/skills/my-skill/scripts/run.mjs", "console.log('must not be copied')");
put(".claude/plugins/cache/mk/cool/1.0.0/skills/use-cool/SKILL.md", "---\ndescription: >\n  Folded line one\n  and two\n---\nbody\n");
put(".claude/plugins/cache/mk/cool/1.0.0/skills/cool-extra/SKILL.md", "---\ndescription: already prefixed\n---\nbody\n");
put(".claude/plugins/installed_plugins.json", JSON.stringify({ plugins: { "cool@mk": [{ installPath: path.join(fakeHome, ".claude/plugins/cache/mk/cool/1.0.0") }] } }));
put(".claude/plugins/synced/aaaa/figmaish/.claude-plugin/plugin.json", JSON.stringify({ name: "figmaish" }));
put(".claude/plugins/synced/aaaa/figmaish/skills/figmaish-use/SKILL.md", "---\ndescription: synced plugin skill\n---\nbody\n");
put(".claude/plugins/synced/aaaa/22bf1341-d051-4d92-9363-8d0dc8349035/skills/nameless/SKILL.md", "---\ndescription: unknown plugin\n---\nbody\n");
const disc = await discoverClaudeSkills(fakeHome);
const dn = disc.map(x => x.name).sort();
assert.deepEqual(dn, ["cool-cool-extra".replace("cool-cool", "cool"), "cool-use-cool", "figmaish-use", "my-skill"].sort(), "discovered names: " + dn.join(","));
const mine = disc.find(x => x.name === "my-skill")!;
assert.equal(mine.description, "Does a thing", "CRLF frontmatter description");
assert.deepEqual(mine.refs.map(r => r.name), ["my-skill-extra"], "references are imported, scripts are not");
assert.ok(mine.content.includes("](my-skill-extra.md)") && mine.content.includes("`my-skill-extra.md`"), "reference links are rewritten to library names");
assert.equal(disc.find(x => x.name === "cool-use-cool")!.description, "Folded line one and two", "folded description");
assert.ok(!dn.some(n => n.includes("nameless")), "a plugin folder with an unknown (uuid) name is skipped");

// manager Figma access: the prompt block names the tools and the skills to read first
const { figmaBlock } = await import("../dist/prompts.js");
const fb = figmaBlock("skills-dir");
assert.ok(fb.includes("mcp__plugin_design_figma__") && fb.includes("skills-dir/figma-use.md") && fb.includes("figma-design-to-code.md"), "figma block content");
assert.ok(chatP(["x"], [], [], memSettings, {}, [], {}, "", fb).includes("Figma tools are available"), "figma block reaches the chat prompt");

// blocked-task triage: only the manager may rewrite a task or reopen it with retry; retry resets the attempt window; bad models are rejected
await write("smoke", undefined, st => {
  const s = st.settings.get();
  s.models = [{ id: "gemini-4-neon-high", name: "Gemini 4 Neon High" }];
  s.modelsAt = Date.now();
  st.settings.set(s);
});
const mgr = await connect("boss", "manager");
r = await call(cc, "collab_update_task", { id: apiT.id, description: "sneaky" });
assert.ok(r.isError && /Only the manager/.test(r.t), "a worker may not rewrite a task: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, retry: true, description: "rewritten by manager" });
assert.ok(!r.isError, "manager retry: " + r.t);
const stR = await readState();
const reT = stR.tasks.find(x => x.id === uiT.id)!;
assert.equal(reT.status, "todo"); assert.equal(reT.description, "rewritten by manager");
assert.ok((reT.attemptsSince ?? 0) > 0, "retry starts a fresh attempt window");
r = await call(mgr, "collab_update_task", { id: uiT.id, model: "agy:not-a-model" });
assert.ok(r.isError, "unknown model must be rejected: " + r.t);
// manager edits dependencies after the fact (collab_update_task dependsOn): replace, loops/self/unknown rejected, empty clears
r = await call(cc, "collab_update_task", { id: uiT.id, dependsOn: [apiT.id] });
assert.ok(r.isError && /Only the manager/.test(r.t), "a worker may not edit dependencies: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, dependsOn: [apiT.id] });
assert.ok(!r.isError && /after: #/.test(r.t), "manager sets dependsOn: " + r.t);
r = await call(mgr, "collab_update_task", { id: apiT.id, dependsOn: [uiT.id] });
assert.ok(r.isError && /loop/.test(r.t), "a dependency loop must be rejected: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, dependsOn: [uiT.id] });
assert.ok(r.isError && /itself/.test(r.t), "self-dependence must be rejected: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, dependsOn: [987654] });
assert.ok(r.isError && /unknown task/.test(r.t), "unknown task id must be rejected: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, dependsOn: [] });
assert.ok(!r.isError && !/after: #/.test(r.t), "an empty array clears dependencies: " + r.t);
// long qualified opencode model id (~113 chars) via MCP create and update
const longMcpModel = "opencode:openrouter/organization-with-a-long-name/very-long-model-identifier-for-testing-length-caps-v2:free#high";
r = await call(mgr, "collab_create_task", { title: "Long MCP model", model: longMcpModel });
assert.ok(!r.isError && r.t.includes(`model: ${longMcpModel}`), "MCP collab_create_task accepts long opencode model: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, model: longMcpModel });
assert.ok(!r.isError && r.t.includes(`model: ${longMcpModel}`), "MCP collab_update_task accepts long opencode model: " + r.t);
r = await call(mgr, "collab_update_task", { id: uiT.id, model: "" });
assert.ok(!r.isError, "clear model override after test: " + r.t);
await mgr.close();

// live changes: git change list + diff, and the static preview's path safety
const { resolveSource, listChanges, fileDiff, staticFile } = await import("../dist/changes.js");
const { execFileSync } = await import("node:child_process");
const repo = path.join(dir, "chg-repo");
mkdirSync(repo, { recursive: true });
const g = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: repo, stdio: "pipe" });
g("init", "-q", "."); writeFileSync(path.join(repo, "a.txt"), "one\n"); g("add", "-A"); g("commit", "-q", "-m", "init");
await write("smoke", undefined, st => { st.projects.put("chg", { name: "chg", path: repo, git: true }); });
writeFileSync(path.join(repo, "a.txt"), "one\nchanged\n"); writeFileSync(path.join(repo, "b.txt"), "new\n");
const chSrc = await resolveSource(await readState(), "proj:chg");
assert.ok(!("error" in chSrc), "source resolves: " + JSON.stringify(chSrc));
const chList = await listChanges(chSrc as Exclude<typeof chSrc, { error: string }>);
assert.deepEqual(chList.files.map(x => x.status + x.path), ["Ma.txt", "?b.txt"], "change list: " + JSON.stringify(chList.files));
const chDiff = await fileDiff(chSrc as Exclude<typeof chSrc, { error: string }>, "a.txt");
assert.ok("diff" in chDiff && chDiff.diff.includes("+changed"), "diff shows the added line");
assert.ok("error" in (await fileDiff(chSrc as Exclude<typeof chSrc, { error: string }>, "../secret")), "a file outside the change list is refused");
assert.equal((await staticFile(repo, "/a.txt")).status, 200);
assert.equal((await staticFile(repo, "/.git/config")).status, 403, ".git is never served");
assert.equal((await staticFile(repo, "/..%2f..%2fx")).status, 403, "encoded traversal is refused");
assert.equal((await staticFile(repo, "/..%5c..%5cx")).status, 403, "encoded backslash traversal is refused");
assert.equal((await staticFile(repo, "/missing.js")).status, 404, "a missing file with an extension is a 404");

// a run working directly in the project folder only shows files touched after it started
const [futRun, pastRun] = await write("smoke", undefined, st => {
  const base = { taskId: 0, agent: "x", model: "m", status: "running" as const, workdir: repo, output: "", kind: "worker" as const };
  return [
    st.runs.insert({ ...base, startedAt: new Date(Date.now() + 5 * 60_000).toISOString() }),  // "started" in the future: nothing is newer
    st.runs.insert({ ...base, startedAt: new Date(Date.now() - 5 * 60_000).toISOString() })   // started before the edits
  ] as const;
});
const stSince = await readState();
const fut = await resolveSource(stSince, `run:${futRun.id}`), past = await resolveSource(stSince, `run:${pastRun.id}`);
assert.ok(!("error" in fut) && !("error" in past), "run sources resolve");
assert.equal((await listChanges(fut as Exclude<typeof fut, { error: string }>)).files.length, 0, "files older than the run start are hidden");
assert.deepEqual((await listChanges(past as Exclude<typeof past, { error: string }>)).files.map(x => x.path), ["a.txt", "b.txt"], "files touched after the run start are shown");

// preview root detection: wwwroot is found when the root has no index.html; launchSettings gives the app's address
const { previewInfo } = await import("../dist/changes.js");
const pv = path.join(dir, "pv-proj");
mkdirSync(path.join(pv, "src", "Web", "wwwroot"), { recursive: true }); mkdirSync(path.join(pv, "src", "Web", "Properties"), { recursive: true });
writeFileSync(path.join(pv, "src", "Web", "wwwroot", "index.html"), "<h1>x</h1>");
writeFileSync(path.join(pv, "src", "Web", "Properties", "launchSettings.json"), JSON.stringify({ profiles: { http: { applicationUrl: "http://127.0.0.1:5999;https://127.0.0.1:5998" } } }));
const pi = await previewInfo(pv);
assert.ok(pi.root.endsWith(path.join("Web", "wwwroot")) && pi.hasIndex, "web root found: " + JSON.stringify(pi));
assert.equal(pi.suggestedUrl, "http://127.0.0.1:5999", "first applicationUrl is suggested");
writeFileSync(path.join(pv, "index.html"), "<h1>root</h1>");
assert.equal((await previewInfo(pv)).root, pv, "a root index.html wins");

// the new React UI (dist/web) is served at / through a traversal-safe resolver
const { resolveWebFile } = await import("../dist/webstatic.js");
const webRoot = path.resolve("dist/web");
const idx = resolveWebFile(webRoot, "");
assert.ok(idx && idx.file === path.join(webRoot, "index.html") && idx.cache === "no-store" && /text\/html/.test(idx.type));
const js = resolveWebFile(webRoot, "app/index-abc.js");
assert.equal(resolveWebFile(webRoot, "app/x"), null, "no SPA fallback below /");
assert.equal(resolveWebFile(webRoot, "app/"), null, "directory path is not the app shell");
assert.ok(js && /javascript/.test(js.type) && /immutable/.test(js.cache));
assert.equal(resolveWebFile(webRoot, "assets/x.js")!.cache, "no-store", "only app/ is immutable");
for (const bad of ["../package.json", "..%2Fpackage.json", "app/../../src/store.ts", "..\\package.json", "C:/Windows/win.ini", "%E0%A4%A",
  "../x.js", "app/../../x.css", "..\\x.js", "..%2Fx.js"])
  assert.equal(resolveWebFile(webRoot, bad), null, "must reject " + bad);
assert.equal(resolveWebFile(webRoot, "app/../sw.js")!.cache, "no-store", "dot-dot out of app/ is not immutable");
assert.equal(resolveWebFile(webRoot, "x.exe"), null, "unknown extension is rejected");
assert.ok(existsSync(path.join(webRoot, "index.html")), "npm run build must produce dist/web/index.html");
assert.ok(readdirSync(path.join(webRoot, "app")).some(f => f.endsWith(".js")), "vite must emit hashed files under dist/web/app");
assert.ok(!/from\s*["']\.\/page\.js["']/.test(readFileSync("dist/dashboard.js", "utf8")),"dashboard must not import the old page");

// deleting a task removes it and drops it from other tasks' dependencies (else saving their deps fails with "unknown task")
const { removeTask } = await import("../dist/store.js");
const rt = { tasks: [{ id: 1 }, { id: 2, dependsOn: [1] }, { id: 3, dependsOn: [1, 2] }] as { id: number; dependsOn?: number[] }[] };
assert.equal(removeTask(rt, 1), true);
assert.deepEqual(rt.tasks, [{ id: 2 }, { id: 3, dependsOn: [2] }], "task 1 removed and unlinked");
assert.equal(removeTask(rt, 99), false, "unknown id is reported");

// concurrency: 20 parallel writes from two processes must all land
const sends = await Promise.all(Array.from({ length: 10 }, (_, i) => [
  call(cc, "collab_send_message", { text: `cc-${i}` }),
  call(ag, "collab_send_message", { text: `ag-${i}` })
]).flat());
for (const x of sends) assert.ok(!x.isError, "a concurrent send failed: " + x.t);
r = await call(cc, "collab_read_messages", { unread_only: false, limit: 100 });
for (let i = 0; i < 10; i++) assert.ok(r.t.includes(`cc-${i}`) && r.t.includes(`ag-${i}`), `lost write ${i}`);

r = await call(ag, "collab_status");
assert.match(r.t, /claude-code: online/);

await cc.close(); await ag.close();

// interview: JSON envelope parsing, turn/answer validation, transcript, file writing and prompt
const iv = await import("../dist/interview.js");
const q = (id: string, opts = ["A", "B"], extra: object = {}) => ({ id, header: "H", text: "T?", multi: false, options: opts.map(label => ({ label })), ...extra });
// envelope parsing
assert.deepEqual(iv.readManagerJson(JSON.stringify({ type: "result", structured_output: { kind: "draft" }, result: "x" })), { kind: "draft" });
assert.deepEqual(iv.readManagerJson(JSON.stringify({ type: "result", result: '{"kind":"questions","questions":[]}' })), { kind: "questions", questions: [] });
assert.deepEqual(iv.readManagerJson('noise {"a":1} more {"kind":"draft"} end'), { kind: "draft" });
assert.equal(iv.readManagerJson("no json here"), null);
// turn validation
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a"), q("b")] }, false).ok, true);
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a")] }, false).ok, true, "a single question is allowed");
assert.equal(iv.validateTurn({ kind: "questions", questions: [] }, false).ok, false, "no questions");
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a", ["A", "B", "C", "D", "E"])] }, false).ok, false, "more than 4 options");
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a"), q("b"), q("c"), q("d"), q("e")] }, false).ok, false, "more than 4");
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a", ["A"]), q("b")] }, false).ok, false, "1 option");
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a", ["A", "A"]), q("b")] }, false).ok, false, "duplicate labels");
assert.equal(iv.validateTurn({ kind: "questions", questions: [q("a"), q("a")] }, false).ok, false, "duplicate ids");
const twoRec = q("a", [], { options: [{ label: "A", recommended: true }, { label: "B", recommended: true }] });
assert.equal(iv.validateTurn({ kind: "questions", questions: [twoRec, q("b")] }, false).ok, false, "two recommended");
const long = iv.validateTurn({ kind: "questions", questions: [q("a", ["A", "B"], { header: "Çok uzun başlık burada" }), q("b")] }, false);
assert.ok(long.ok && long.value.kind === "questions" && long.value.questions[0].header.length === 12);
const cappedQ = iv.validateTurn({
  kind: "questions",
  questions: [q("a", [], { text: "t".repeat(500), options: [{ label: "l".repeat(150), description: "d".repeat(400) }, { label: "B" }] }), q("b")]
}, false);
assert.ok(cappedQ.ok && cappedQ.value.kind === "questions" && cappedQ.value.questions[0].text.length === 400 && cappedQ.value.questions[0].options[0].label.length === 120 && cappedQ.value.questions[0].options[0].description?.length === 300);
assert.deepEqual(iv.validateTurn({ kind: "questions", questions: [q("a"), q("b")] }, true), { ok: false, reason: "taslak bekleniyordu" });
const d = { brief: "x".repeat(9000), conventions: "c", requirements: "r", agents: "g" };
const dv = iv.validateTurn({ kind: "draft", draft: d }, true);
assert.ok(dv.ok && dv.value.kind === "draft" && dv.value.draft.brief.length === 8000);
const cappedD = iv.validateTurn({ kind: "draft", draft: { brief: "b", conventions: "c", requirements: "r".repeat(65_000), agents: "g".repeat(65_000) } }, true);
assert.ok(cappedD.ok && cappedD.value.kind === "draft" && cappedD.value.draft.requirements.length === 60_000 && cappedD.value.draft.agents.length === 60_000);
assert.equal(iv.validateTurn({ kind: "draft", draft: { ...d, agents: " " } }, true).ok, false, "empty draft field");
assert.equal(iv.validateTurn(null, false).ok, false);
// answers
const qs = [q("a"), q("b", ["X", "Y", "Z"], { multi: true })];
assert.deepEqual(iv.validateAnswers(qs, [{ questionId: "a", selected: ["A"] }, { questionId: "b", selected: ["X", "Z"] }], false),
  { ok: true, value: [{ questionId: "a", selected: ["A"] }, { questionId: "b", selected: ["X", "Z"] }] });
assert.deepEqual(iv.validateAnswers(qs, [{ questionId: "a", selected: ["A"] }], false), { ok: false, error: "Bütün soruları cevaplayın." });
assert.equal(iv.validateAnswers(qs, [{ questionId: "a", selected: ["A"] }], true).ok, true, "finish allows partial");
assert.deepEqual(iv.validateAnswers(qs, [{ questionId: "a", selected: ["A", "B"] }, { questionId: "b", selected: ["X"] }], false), { ok: false, error: "Geçersiz cevap." });
assert.deepEqual(iv.validateAnswers(qs, [{ questionId: "a", selected: ["Q"] }, { questionId: "b", selected: ["X"] }], false), { ok: false, error: "Geçersiz cevap." });
const oth = iv.validateAnswers(qs, [{ questionId: "a", selected: [], other: "  kendi  " }, { questionId: "b", selected: ["X"], other: "   " }], false);
assert.ok(oth.ok && oth.value[0].other === "kendi" && oth.value[1].other === undefined);
// transcript
const ivState = { status: "asking" as const, turns: [{ questions: qs, answers: [{ questionId: "a", selected: ["A"], other: "not" }] }], startedAt: "", updatedAt: "" };
const tx = iv.transcript(ivState);
assert.match(tx, /Turn 1/); assert.match(tx, /Answer: A; Other: not/); assert.match(tx, /Answer: \(none\)/);
// files
const fdir = mkdtempSync(path.join(os.tmpdir(), "iv-"));
const draft = { brief: "b", conventions: "c", requirements: "# R", agents: "# A" };
assert.deepEqual(await iv.writeInterviewFiles(path.join(fdir, "nope"), draft, []), { ok: false, missing: true });
assert.deepEqual(await iv.writeInterviewFiles(fdir, draft, []), { ok: true });
assert.equal(readFileSync(path.join(fdir, "CLAUDE.md"), "utf8"), "@AGENTS.md\n");
assert.equal(readFileSync(path.join(fdir, "GEREKSINIMLER.md"), "utf8"), "# R");
assert.deepEqual(await iv.writeInterviewFiles(fdir, { ...draft, agents: "# A2" }, []), { ok: false, exists: ["GEREKSINIMLER.md", "AGENTS.md", "CLAUDE.md"] });
assert.equal(readFileSync(path.join(fdir, "AGENTS.md"), "utf8"), "# A", "nothing written on conflict");
assert.deepEqual(await iv.writeInterviewFiles(fdir, { ...draft, agents: "# A2" }, ["GEREKSINIMLER.md", "AGENTS.md", "CLAUDE.md"]), { ok: true });
assert.equal(readFileSync(path.join(fdir, "AGENTS.md"), "utf8"), "# A2");
assert.deepEqual(await iv.writeInterviewFiles(fdir, { ...draft, agents: "# A3" }, ["AGENTS.md"]), { ok: false, exists: ["GEREKSINIMLER.md", "CLAUDE.md"] });
const fdir2 = mkdtempSync(path.join(os.tmpdir(), "iv-fresh-"));
assert.deepEqual(await iv.writeInterviewFiles(fdir2, draft, []), { ok: true });
assert.equal(readFileSync(path.join(fdir2, "AGENTS.md"), "utf8"), "# A");
// prompt
// chat cards: questions reuse the interview limits; a project proposal needs a name, an absolute folder and a brief
{
  const cc = await import("../dist/chatcards.js");
  const qq = (id: string) => ({ id, header: "H" + id, text: "T", multi: false, options: [{ label: "x" }, { label: "y", recommended: true }] });
  assert.equal(cc.questionsCard([qq("a")]).ok, true);
  assert.equal(cc.questionsCard([]).ok, false);
  assert.equal(cc.questionsCard([qq("a"), qq("b"), qq("c"), qq("d"), qq("e")]).ok, false);
  const abs = (p: string) => /^[A-Za-z]:[\\/]/.test(p);
  const okP = cc.projectCard({ name: "dukkan", path: "C:\\p\\shop", brief: " b ", conventions: "" }, new Set(), abs);
  assert.ok(okP.ok && okP.card.brief === "b" && !("conventions" in okP.card) && !okP.card.draft, "minimal proposal");
  assert.equal(cc.projectCard({ name: "a/b", path: "C:\\p", brief: "b" }, new Set(), abs).ok, false, "bad name");
  assert.equal(cc.projectCard({ name: "a", path: "p\\rel", brief: "b" }, new Set(), abs).ok, false, "relative path");
  assert.equal(cc.projectCard({ name: "a", path: "C:\\p", brief: " " }, new Set(), abs).ok, false, "empty brief");
  assert.equal(cc.projectCard({ name: "a", path: "C:\\p", brief: "b", requirements: "r" }, new Set(), abs).ok, false, "requirements without agents");
  const withDraft = cc.projectCard({ name: "a", path: "C:\\p", brief: "b", requirements: "r", agents: "g",
    teams: [{ name: "sunucu", description: "d", instructions: "i", startAfter: [], talksTo: [], ownsApi: false, skills: [{ name: "known", why: "w" }, { name: "nope", why: "w" }] }] }, new Set(["known"]), abs);
  assert.ok(withDraft.ok && withDraft.card.draft?.teams?.[0]?.skills.length === 1, "unknown skills are dropped");
  const card = cc.questionsCard([qq("a"), { ...qq("b"), multi: true, options: [{ label: "x" }, { label: "y" }, { label: "z" }] }]);
  assert.ok(card.ok);
  if (card.ok) {
    assert.equal(cc.answersText(card.card.questions, [{ questionId: "a", selected: ["y"] }, { questionId: "b", selected: ["x", "z"], other: "w" }]), "Ha: y\nHb: x, z, w");
    assert.match(cc.cardText(card.card), /\[Questions for the user\][\s\S]*y \(recommended\)/);
  }
  assert.ok(okP.ok && /waiting for the user/.test(cc.cardText(okP.card)) && /created it/.test(cc.cardText({ ...okP.card, status: "created" })));
}
const { interviewPrompt } = await import("../dist/prompts.js");
const pr = interviewPrompt({ name: "p", path: fdir, git: false, brief: "kargo takip" }, ivState, { language: "tr" } as never, true, "bad");
assert.match(pr, /kargo takip/); assert.match(pr, /Turkish/); assert.match(pr, /produce the draft/); assert.match(pr, /previous reply was invalid: bad/);
const bigDesc = "d".repeat(2000);
const bigIv = {
  status: "asking" as const,
  turns: Array.from({ length: 8 }, (_, ti) => ({
    questions: Array.from({ length: 4 }, (_, qi) => ({
      id: `t${ti}q${qi}`, header: `H${qi}`, text: `Q ${ti}-${qi}?`, multi: false,
      options: [{ label: "A", description: bigDesc }, { label: "B", description: bigDesc }]
    }))
  })),
  startedAt: "", updatedAt: ""
};
const bigPr = interviewPrompt({ name: "p", path: fdir, git: false, brief: "kargo takip" }, bigIv, { language: "tr" } as never, true, "bad");
assert.match(bigPr, /produce the draft/);
assert.match(bigPr, /previous reply was invalid: bad/);
assert.match(bigPr, /Reply only with the JSON object/);

// interview teams: ready turn, team normalisation, strict apply checks, skill catalog, prompt cap & stdin args, shared checkTeam
const lib = new Set(["tdd", "ui-kit", "api-sec"]);
const tm = (name: string, extra: object = {}) => ({ name, description: "d", instructions: "i", startAfter: [], talksTo: [], ownsApi: false, skills: [], ...extra });
const base = { brief: "b", conventions: "c", requirements: "r", agents: "g" };
// ready
assert.deepEqual(iv.validateTurn({ kind: "ready" }, false), { ok: true, value: { kind: "ready" } });
assert.deepEqual(iv.validateTurn({ kind: "ready" }, true), { ok: false, reason: "taslak bekleniyordu" });
assert.deepEqual(iv.validateTurn({ kind: "draft", draft: { brief: "b", conventions: "c", requirements: "r", agents: "g" } }, false, new Set()), { ok: true, value: { kind: "ready" } });
// teams normalisation
const t1 = iv.validateTurn({ kind: "draft", draft: { ...base, teams: [
  tm("sunucu", { ownsApi: true, skills: [{ name: "api-sec", why: "x".repeat(300) }, { name: "nope", why: "y" }, { name: "api-sec", why: "z" }] }),
  tm("arayuz", { startAfter: ["sunucu", "ghost", "arayuz"], talksTo: ["sunucu", "sunucu"] }) ] } }, true, lib);
assert.ok(t1.ok && t1.value.kind === "draft");
const T = t1.value.draft.teams!;
assert.deepEqual(T[0].skills, [{ name: "api-sec", why: "x".repeat(200) }]);
assert.deepEqual(T[1].startAfter, ["sunucu"]); assert.deepEqual(T[1].talksTo, ["sunucu"]);
const many = Array.from({ length: 15 }, (_, i) => ({ name: "s" + i, why: "w" }));
const lib15 = new Set(many.map(m => m.name));
const t2 = iv.validateTurn({ kind: "draft", draft: { ...base, teams: [tm("a", { skills: many })] } }, true, lib15);
assert.ok(t2.ok && t2.value.kind === "draft" && t2.value.draft.teams![0].skills.length === 12);
assert.equal(iv.validateTurn({ kind: "draft", draft: { ...base, teams: [tm("a/b")] } }, true, lib).ok, false, "bad name");
assert.equal(iv.validateTurn({ kind: "draft", draft: { ...base, teams: [tm("a"), tm("a")] } }, true, lib).ok, false, "duplicate");
assert.equal(iv.validateTurn({ kind: "draft", draft: { ...base, teams: [tm("a", { startAfter: ["b"] }), tm("b", { startAfter: ["a"] })] } }, true, lib).ok, false, "cycle");
assert.equal(iv.validateTurn({ kind: "draft", draft: { ...base, teams: Array.from({ length: 7 }, (_, i) => tm("t" + i)) } }, true, lib).ok, false, "> 6");
assert.ok(iv.validateTurn({ kind: "draft", draft: base }, true, lib).ok, "no teams is fine");
// an empty list (what Codex strict mode emits for "no teams") reads as no team proposal
assert.deepEqual(iv.validateTurn({ kind: "draft", draft: { ...base, teams: [] } }, true, lib), { ok: true, value: { kind: "draft", draft: base } });
// strict check for apply
assert.deepEqual(iv.checkDraftTeams([tm("a", { skills: [{ name: "nope", why: "" }] })], { tdd: {} }), { ok: false, error: "Bilinmeyen beceri: nope" });
assert.deepEqual(iv.checkDraftTeams([tm("a", { skills: [null] })], { tdd: {} }), { ok: false, error: "Geçersiz beceri." });
assert.deepEqual(iv.checkDraftTeams([tm("a", { skills: [{ name: "  ", why: "" }] })], { tdd: {} }), { ok: false, error: "Geçersiz beceri." });
assert.deepEqual(iv.checkDraftTeams([tm("a", { startAfter: ["b"] }), tm("b", { startAfter: ["a"] })], {}), { ok: false, error: "Başlama sırası döngü oluşturuyor." });
assert.deepEqual(iv.checkDraftTeams([tm("a/b")], {}), { ok: false, error: "Takım adı geçersiz: a/b" });
assert.deepEqual(iv.checkDraftTeams([tm("a"), tm("a")], {}), { ok: false, error: "Aynı adda iki takım: a" });
assert.deepEqual(iv.checkDraftTeams(Array.from({ length: 7 }, (_, i) => tm("t" + i)), {}), { ok: false, error: "En çok 6 takım." });
assert.deepEqual(iv.checkDraftTeams([tm("a", { skills: many.slice(0, 13) })], Object.fromEntries(many.map(m => [m.name, {}]))), { ok: false, error: "Bir takımda en çok 12 beceri." });
assert.equal(iv.checkDraftTeams([tm("a")], {}).ok, true);
assert.equal(iv.checkDraftTeams([], {}).ok, true);
assert.deepEqual(iv.conflictingTeams({ a: {}, x: {} }, [tm("a"), tm("b")], []), ["a"]);
assert.deepEqual(iv.conflictingTeams({ a: {} }, [tm("a")], ["a"]), []);
// catalog
assert.equal(iv.skillCatalog({ b: { name: "b", description: "x".repeat(150) }, a: { name: "a" } }), "a\nb — " + "x".repeat(100));
// prompt: ready wording in question turns, catalog only in draft turns, larger cap
const pq = interviewPrompt({ name: "p", path: fdir, git: false }, ivState, { language: "tr" } as never, false, undefined, "CATALOG-LINE");
assert.match(pq, /"kind":"ready"/); assert.doesNotMatch(pq, /CATALOG-LINE/);
assert.match(pq, /Start from that idea/); assert.match(pq, /never pad with filler options/); assert.match(pq, /Ask 1 to 4 questions/);
const pd = interviewPrompt({ name: "p", path: fdir, git: false }, ivState, { language: "tr" } as never, true, undefined, "CATALOG-LINE\n" + "z".repeat(40000));
assert.match(pd, /CATALOG-LINE/); assert.ok(pd.length > 40000, "interview prompts are not cut at 28k");
const pdEmpty = interviewPrompt({ name: "p", path: fdir, git: false }, ivState, { language: "tr" } as never, true, undefined, "");
assert.match(pdEmpty, /No skills are installed; leave skills empty/);
// spawn args: interview prompt goes over stdin, never in argv; other modes keep -p <prompt>
const { engineArgs } = await import("../dist/dispatcher.js");
const hugePrompt = "INTERVIEW-PROMPT-BODY-" + "z".repeat(40_000);
const ivSpawn = engineArgs({ engine: "claude", model: "sonnet-high" }, hugePrompt, "edits", undefined, [], undefined, undefined, { schema: "{}" });
assert.equal(ivSpawn.args[0], "-p");
assert.equal(ivSpawn.args[1], "--model");
assert.ok(!ivSpawn.args.some(a => a.includes("INTERVIEW-PROMPT-BODY-")), "interview prompt must not appear in spawn argv");
assert.equal(ivSpawn.stdin, hugePrompt, "interview prompt is delivered via stdin");
const workerSpawn = engineArgs({ engine: "claude", model: "sonnet" }, "WORKER-PROMPT", "edits");
assert.equal(workerSpawn.args[0], "-p");
assert.equal(workerSpawn.args[1], "WORKER-PROMPT");
assert.equal(workerSpawn.stdin, undefined);
// team check shared with /api/team
const { checkTeam } = await import("../dist/teams.js");
assert.equal(checkTeam({}, { tdd: {} }, { name: "a", startAfter: [], skills: ["tdd"] }), null);
assert.match(String(checkTeam({}, {}, { name: "a", startAfter: ["ghost"], skills: [] })), /Bilinmeyen takım/);
assert.match(String(checkTeam({}, {}, { name: "a/b", startAfter: [], skills: [] })), /Takım adı/);
assert.match(String(checkTeam({}, {}, { name: "a", startAfter: [], skills: ["nope"] })), /Bilinmeyen beceri/);

// project chats: addMessage, messagesFor, chatContext/setChatFrom, projectForSender, restoreProjectChat, queueAppend, projectFile
const chat = await import("../dist/chat.js");
const { storeOf } = await import("../dist/db/memory.js");
const cdir = mkdtempSync(path.join(os.tmpdir(), "chat-"));
const S = () => ({ nextMessageId: 1, messages: [], projects: { a: { name: "a", path: cdir, git: false }, b: { name: "b", path: path.join(cdir, "b"), git: false } }, tasks: [], settings: {} } as never);
// addMessage + messagesFor
const s1 = S();
chat.addMessage(storeOf(s1), { from: "you", to: "manager", text: "genel" });
chat.addMessage(storeOf(s1), { from: "you", to: "manager", text: "A1", project: "a" });
chat.addMessage(storeOf(s1), { from: "you", to: "manager", text: "Z", project: "yok" });
assert.deepEqual(chat.messagesFor(storeOf(s1), "a").map((m: { text: string }) => m.text), ["A1"]);
assert.deepEqual(chat.messagesFor(storeOf(s1), null).map((m: { text: string }) => m.text), ["genel", "Z"]);
// context and chatFrom
chat.setChatFrom(storeOf(s1), "a", 99);
assert.equal(chat.chatContext(storeOf(s1), "a").messages.length, 0);
assert.equal(chat.chatContext(storeOf(s1), null).messages.length, 2);
// sender project
const s2 = { ...S(), tasks: [{ id: 1, assignee: "agy-3", status: "in_progress", project: "b" }] } as never;
assert.equal(chat.projectForSender(storeOf(s2), "agy-3"), "b");
assert.equal(chat.projectForSender(storeOf(s2), "agy-3", "a"), "a");
assert.equal(chat.projectForSender(storeOf(s2), "other"), undefined);
// restore
const s3 = S();
const lines = [JSON.stringify({ id: 5, from: "you", to: "manager", text: "eski", at: "2026-01-01T00:00:00Z" }), "{bozuk", ...Array.from({ length: 250 }, (_, i) => JSON.stringify({ id: 10 + i, from: "manager", to: "all", text: "m" + i, at: "2026-01-01T00:00:00Z" }))];
assert.equal(chat.restoreProjectChat(storeOf(s3), (s3 as never as { projects: Record<string, unknown> }).projects.a as never, lines), 200);
assert.equal(chat.messagesFor(storeOf(s3), "a").at(-1).text, "m249");
assert.equal(chat.restoreProjectChat(storeOf(s3), (s3 as never as { projects: Record<string, unknown> }).projects.a as never, lines), 0, "no double restore");
// files: append after a successful write only (uses the smoke's temp COLLAB_DIR)
const before = existsSync(chat.chatFile(cdir)) ? readFileSync(chat.chatFile(cdir), "utf8") : "";
await assert.rejects(write("t", "human", () => { queueAppend(chat.chatFile(cdir), "X\n"); throw new Error("boom"); }));
assert.equal(existsSync(chat.chatFile(cdir)) ? readFileSync(chat.chatFile(cdir), "utf8") : "", before, "nothing appended on failure");
await write("t", "human", () => { queueAppend(chat.chatFile(cdir), "Y\n"); });
assert.ok(readFileSync(chat.chatFile(cdir), "utf8").endsWith("Y\n"));
// legacy folder fallback
mkdirSync(path.join(cdir, ".collab"), { recursive: true }); writeFileSync(path.join(cdir, ".collab", "ROADMAP.md"), "old");
assert.equal(await chat.projectFile(cdir, "ROADMAP.md"), path.join(cdir, ".collab", "ROADMAP.md"));
mkdirSync(path.join(cdir, ".agentcommander"), { recursive: true }); writeFileSync(path.join(cdir, ".agentcommander", "ROADMAP.md"), "new");
assert.equal(await chat.projectFile(cdir, "ROADMAP.md"), path.join(cdir, ".agentcommander", "ROADMAP.md"));
// memoryKey: spaces sanitized to valid collab_write_note key, null → general
assert.equal(chat.memoryKey("My App"), "manager/hafiza/My_App");
assert.equal(chat.memoryKey(null), "manager/hafiza");
// restore respects project.chatFrom across remapped ids
const s4 = { ...S(), nextMessageId: 50 } as never;
const p4 = (s4 as never as { projects: Record<string, { name: string; path: string; git: boolean; chatFrom?: number }> }).projects.a!;
p4.chatFrom = 4;
const lines5 = [1, 2, 3, 4, 5].map(id => JSON.stringify({ id, from: "you", to: "manager", text: `m${id}`, at: "2026-01-01T00:00:00Z" }));
assert.equal(chat.restoreProjectChat(storeOf(s4), p4 as never, lines5), 5);
assert.deepEqual(chat.chatContext(storeOf(s4), "a").messages.map((m: { text: string }) => m.text), ["m4", "m5"]);
const s5 = { ...S(), nextMessageId: 50 } as never;
const p5 = (s5 as never as { projects: Record<string, { name: string; path: string; git: boolean; chatFrom?: number }> }).projects.a!;
p5.chatFrom = 99;
assert.equal(chat.restoreProjectChat(storeOf(s5), p5 as never, lines5), 5);
assert.equal(p5.chatFrom, (s5 as never as { nextMessageId: number }).nextMessageId);
assert.equal(chat.chatContext(storeOf(s5), "a").messages.length, 0);
// visibleTo
assert.equal(chat.visibleTo(undefined, { project: "a" }), true);
assert.equal(chat.visibleTo(undefined, {}), true);
assert.equal(chat.visibleTo("a", {}), true);
assert.equal(chat.visibleTo("a", { project: "a" }), true);
assert.equal(chat.visibleTo("a", { project: "b" }), false);
// MCP tool scoping when COLLAB_PROJECT is set
const pdirA = path.join(cdir, "mcp-a"), pdirB = path.join(cdir, "mcp-b");
mkdirSync(pdirA, { recursive: true }); mkdirSync(pdirB, { recursive: true });
await write("smoke", undefined, st => {
  st.projects.put("mcpA", { name: "mcpA", path: pdirA, git: false });
  st.projects.put("mcpB", { name: "mcpB", path: pdirB, git: false });
  chat.addMessage(st, { from: "you", to: "all", text: "MSG-GEN-SCOPE" });
  chat.addMessage(st, { from: "you", to: "all", text: "MSG-A-SCOPE", project: "mcpA" });
  chat.addMessage(st, { from: "you", to: "all", text: "MSG-B-SCOPE", project: "mcpB" });
});
const scoped = await connect("scoped-mgr", "manager", { COLLAB_PROJECT: "mcpA" });
r = await call(scoped, "collab_create_task", { title: "Scoped task A" });
assert.ok(!r.isError, "scoped create task: " + r.t);
await write("smoke", undefined, st => {
  const now = new Date().toISOString();
  st.tasks.insert({ title: "Other task B", description: "", status: "todo", project: "mcpB", assignee: null, createdBy: "smoke", createdAt: now, updatedAt: now, log: [] });
});
assert.equal((await readState()).tasks.find(t => t.title === "Scoped task A")?.project, "mcpA", "collab_create_task defaults project to COLLAB_PROJECT");
r = await call(scoped, "collab_list_tasks");
assert.ok(r.t.includes("Scoped task A") && !r.t.includes("Other task B") && !r.t.includes("Build UI"), "collab_list_tasks returns only tasks of COLLAB_PROJECT: " + r.t);
r = await call(scoped, "collab_read_messages", { unread_only: false, limit: 100 });
assert.ok(r.t.includes("MSG-A-SCOPE") && r.t.includes("MSG-GEN-SCOPE") && !r.t.includes("MSG-B-SCOPE"), "collab_read_messages returns project + general only: " + r.t);
await scoped.close();

// archived and unregistered projects: agents can neither create nor take their work, and do not see archived tasks
{
  const now = new Date().toISOString();
  const [kept, gone, busy] = await write("smoke", undefined, st => {
    st.projects.put("arsiv", { name: "arsiv", path: pdirA, git: false, archivedAt: now });
    const add = (title: string, project: string, running: { status?: "in_progress"; assignee?: string } = {}) =>
      st.tasks.insert({ title, description: "", status: "todo", project, assignee: null, createdBy: "smoke", createdAt: now, updatedAt: now, log: [], ...running }).id;
    return [add("ARCHIVED-TASK", "arsiv"), add("REMOVED-TASK", "kayitsiz"), add("RUNNING-TASK", "kayitsiz", { status: "in_progress", assignee: "arsiv-worker" })] as const;
  });
  const mgr = await connect("arsiv-mgr", "manager");
  const hand = await connect("arsiv-worker", "worker");
  const registered = Object.entries((await readState()).projects).filter(([, p]) => !p.archivedAt).map(([n]) => n).join(", ");
  r = await call(mgr, "collab_create_task", { title: "x", project: "yok" });
  assert.ok(r.isError, "unknown project: " + r.t);
  assert.equal(r.t, `Unknown project "yok". Registered projects: ${registered}.`);
  const refusal = 'Project "arsiv" is archived. Ask the user to restore it on the dashboard first.';
  r = await call(mgr, "collab_create_task", { title: "x", project: "arsiv" });
  assert.ok(r.isError && r.t === refusal, "archived project: " + r.t);
  const scopedArchived = await connect("arsiv-scoped", "manager", { COLLAB_PROJECT: "arsiv" });
  r = await call(scopedArchived, "collab_create_task", { title: "x" });
  assert.ok(r.isError && r.t === refusal, "archived project from COLLAB_PROJECT: " + r.t);
  await scopedArchived.close();
  for (const name of ["collab_list_tasks", "collab_status"]) {
    r = await call(mgr, name);
    assert.ok(!r.t.includes("ARCHIVED-TASK") && r.t.includes("REMOVED-TASK"), name + ": " + r.t);
  }
  const open = (await readState()).tasks.filter(t => t.status !== "done" && t.project !== "arsiv").length;
  assert.ok((await call(mgr, "collab_status")).t.includes(`## Open tasks: ${open}\n`), "archived tasks are not counted");
  r = await call(hand, "collab_wait_for_work", { timeout_seconds: 1 });
  assert.ok(!r.t.includes("ARCHIVED-TASK") && !r.t.includes("REMOVED-TASK"), "held work is not offered to a worker: " + r.t);
  for (const id of [kept, gone]) {
    r = await call(hand, "collab_update_task", { id, claim: true });
    assert.ok(r.isError && /archived or no longer registered/.test(r.t), "claim: " + r.t);
    r = await call(hand, "collab_update_task", { id, status: "in_progress" });
    assert.ok(r.isError && /archived or no longer registered/.test(r.t), "start without claim: " + r.t);
    r = await call(mgr, "collab_update_task", { id, status: "in_progress", assignee: "arsiv-worker" });
    assert.ok(r.isError && /archived or no longer registered/.test(r.t), "start for someone else: " + r.t);
    r = await call(hand, "collab_update_task", { id, note: "still reporting" });
    assert.ok(!r.isError, "a note still works: " + r.t);
  }
  // work that was already going on can still report
  for (const args of [{ status: "in_progress", note: "still on it" }, { status: "review", note: "finished" }]) {
    r = await call(hand, "collab_update_task", { id: busy, ...args });
    assert.ok(!r.isError, "running work reports: " + r.t);
  }

  // held tasks do not fill the approval queue
  const set = (permission: "full" | "sandbox") => write("smoke", undefined, st => { st.settings.set({ ...st.settings.get(), permission }); });
  const previous = await read(st => st.settings.get().permission);
  const filler = await write("smoke", undefined, st => Array.from({ length: 20 }, () =>
    st.tasks.insert({ title: "held approval", description: "", status: "todo", project: "arsiv", needsApproval: true, assignee: null, createdBy: "smoke", createdAt: now, updatedAt: now, log: [] }).id));
  await set("full");
  r = await call(mgr, "collab_create_task", { title: "Fits the queue" });
  assert.ok(!r.isError, "held tasks do not count: " + r.t);
  await set(previous);
  await write("smoke", undefined, st => { for (const id of [...filler, kept, gone, busy]) st.tasks.delete(id); st.projects.delete("arsiv"); });
  await mgr.close();
  await hand.close();
}

// chat cards over MCP: only during a manager chat run (COLLAB_CHAT=1); messages land in the run's project conversation
{
  const ask = { questions: [{ id: "a", header: "Platform", text: "Nerede çalışsın?", multi: false, options: [{ label: "Web" }, { label: "Masaüstü" }] }] };
  const plainMgr = await connect("plain-mgr", "manager", { COLLAB_PROJECT: "mcpA" });
  r = await call(plainMgr, "collab_ask_user", ask);
  assert.ok(r.isError && /only while you answer/.test(r.t), "ask outside chat: " + r.t);
  await plainMgr.close();
  const chatMgr = await connect("manager", "manager", { COLLAB_CHAT: "1", COLLAB_PROJECT: "mcpA" });
  r = await call(chatMgr, "collab_ask_user", ask);
  assert.ok(!r.isError, "ask in chat: " + r.t);
  r = await call(chatMgr, "collab_ask_user", { questions: [{ ...ask.questions[0], options: [{ label: "x" }, { label: "x" }] }] });
  assert.ok(r.isError && /unique/.test(r.t), "duplicate option labels: " + r.t);
  const asked = (await readState()).messages.filter(m => m.card?.type === "questions");
  assert.equal(asked.length, 1); assert.equal(asked[0]!.project, "mcpA"); assert.equal(asked[0]!.kind, "chat");
  const absPath = path.join(dir, "from-chat");
  await write("smoke", undefined, st => { st.projects.put("arsivde", { name: "arsivde", path: pdirA, git: false, archivedAt: new Date().toISOString() }); });
  r = await call(chatMgr, "collab_propose_project", { name: "arsivde", path: absPath, brief: "x" });
  assert.ok(r.isError && r.t.includes('Project "arsivde" is archived.'), "archived name: " + r.t);
  await write("smoke", undefined, st => { st.projects.delete("arsivde"); });
  r = await call(chatMgr, "collab_propose_project", { name: "mcpA", path: absPath, brief: "x" });
  assert.ok(r.isError && /already exists/.test(r.t), "existing name: " + r.t);
  r = await call(chatMgr, "collab_propose_project", { name: "sohbet", path: absPath, brief: "Kafe rezervasyonu" });
  assert.ok(!r.isError, "propose: " + r.t);
  const prop = (await readState()).messages.find(m => m.card?.type === "project");
  assert.ok(prop?.card?.type === "project" && prop.card.path === absPath && !prop.card.status);
  assert.equal(existsSync(absPath), false, "proposing never creates the folder");
  await chatMgr.close();
}

// Task 4 (opencode-any-manager): dispatcher wiring for agy manager/interview, collabEnv, setup guard, non-agy unchanged
{
  const { spawn } = await import("node:child_process");
  const { getEngine, setEnginesForTest } = await import("../dist/engines/index.js");
  const { startPlan, startInterviewTurn, managerActive, collabEnv, resetManagerBackoffForTest, chatReplyText } = await import("../dist/dispatcher.js");
  const { COLLAB_DIR } = await import("../dist/store.js");

  const dispProj = path.join(dir, "disp-proj");
  mkdirSync(dispProj, { recursive: true });
  await write("smoke", undefined, st => {
    st.projects.put("disp", { name: "disp", path: dispProj, git: false, brief: "smoke brief" });
  });

  const waitLatestManagerRun = async () => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const st = await readState();
      const latest = st.runs.at(-1);
      if (latest && latest.status !== "running" && !managerActive()) return latest;
      await new Promise(res => setTimeout(res, 25));
    }
    throw new Error("Timed out waiting for fake manager run to finish");
  };

  const makeFakeRun = (captured: Record<string, unknown>[], resultText: string) =>
    (req: Record<string, unknown>) => {
      captured.push(req);
      const child = spawn(process.execPath, ["-e", ""], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      return { child, read: () => resultText, result: async () => resultText };
    };

  const realAgy = getEngine("agy")!;
  const realCodex = getEngine("codex")!;
  const realClaude = getEngine("claude")!;
  const realOpencode = getEngine("opencode")!;
  const prevSettings = await read(st => st.settings.get());

  try {
    // 1. agy manager with missing setup fails before spawning with the Turkish setup message
    const capMissing: Record<string, unknown>[] = [];
    setEnginesForTest([
      realClaude,
      {
        ...realAgy,
        managerSetup: { status: async () => ({ state: "missing" as const, legacy: [] }), install: async () => undefined },
        run: makeFakeRun(capMissing, "ok") as never
      },
      realCodex,
      realOpencode
    ]);
    await write("smoke", undefined, st => {
      const s = st.settings.get();
      s.paused = false;
      s.permission = "sandbox";
      s.manager = { engine: "agy", model: "gemini-4-neon-high" };
      st.settings.set(s);
    });
    assert.deepEqual(await startPlan("disp"), { ok: true });
    const runMissing = await waitLatestManagerRun();
    assert.equal(capMissing.length, 0, "agy manager must not spawn when setup is missing");
    assert.equal(runMissing.status, "error");
    assert.ok(
      runMissing.output.includes("Hazırlık hatası: Antigravity üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla."),
      "unexpected setup error output: " + runMissing.output
    );

    // 1b. chatReplyText surfaces "Hazırlık hatası:" (trimmed, max 300 chars) instead of generic text
    assert.equal(
      chatReplyText(false, runMissing.output, 0),
      "Hazırlık hatası: Antigravity üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla."
    );
    const longSetupErr = "  Hazırlık hatası: " + "a".repeat(350) + "\nsecond line ignored";
    const builtLong = chatReplyText(false, longSetupErr, 0);
    assert.equal(builtLong.length, 300);
    assert.ok(builtLong.startsWith("Hazırlık hatası: aaa") && !builtLong.includes("second line"));
    assert.equal(chatReplyText(true, "  Yanıt  ", 0), "Yanıt");
    assert.equal(chatReplyText(false, "Çıkış kodu 1.", 0), "Mesajınıza yanıt üretemedim; bir kez daha deneyeceğim.");
    assert.equal(chatReplyText(false, "Çıkış kodu 1.", 1), "Mesajınıza yanıt üretemedim.");

    // 1c. managerActive() is true while managerSetup.status is still pending and returns to idle after finish (ok and error paths)
    for (const setupState of ["ok", "missing"] as const) {
      resetManagerBackoffForTest();
      let resolveStatus!: (v: { state: "ok" | "missing"; legacy: string[] }) => void;
      const gate = new Promise<{ state: "ok" | "missing"; legacy: string[] }>(res => { resolveStatus = res; });
      const capRace: Record<string, unknown>[] = [];
      setEnginesForTest([
        realClaude,
        {
          ...realAgy,
          managerSetup: { status: () => gate, install: async () => undefined },
          run: makeFakeRun(capRace, "planned") as never
        },
        realCodex,
        realOpencode
      ]);
      await write("smoke", undefined, st => {
        const s = st.settings.get();
        s.paused = false;
        s.permission = "sandbox";
        s.manager = { engine: "agy", model: "gemini-4-neon-high" };
        st.settings.set(s);
      });
      assert.equal(managerActive(), false, `idle before race test (${setupState})`);
      assert.deepEqual(await startPlan("disp"), { ok: true });
      assert.equal(managerActive(), true, `managerActive() must be true before managerSetup.status resolves (${setupState})`);
      const second = await startPlan("disp");
      assert.equal(second.ok, false, `concurrent manager start must be rejected while starting (${setupState})`);
      resolveStatus({ state: setupState, legacy: [] });
      const raceRun = await waitLatestManagerRun();
      assert.equal(managerActive(), false, `managerActive() must return to idle after finish (${setupState})`);
      assert.equal(capRace.length, setupState === "ok" ? 1 : 0);
      assert.equal(raceRun.status, setupState === "ok" ? "ok" : "error");
    }

    // 2. agy manager in non-full mode: neutralCwd, sandbox write_file rules + defaultSandboxRules + sandboxAllow, no addDirs, managerSandboxNote, env
    const capSbx: Record<string, unknown>[] = [];
    setEnginesForTest([
      realClaude,
      {
        ...realAgy,
        managerSetup: { status: async () => ({ state: "ok" as const, legacy: [] }), install: async () => undefined },
        run: makeFakeRun(capSbx, "planned") as never
      },
      realCodex,
      realOpencode
    ]);
    await write("smoke", undefined, st => {
      const s = st.settings.get();
      s.permission = "sandbox";
      s.context7 = true;
      s.sandboxAllow = ["read_url(custom-mgr.test)"];
      s.manager = { engine: "agy", model: "gemini-4-neon-high" };
      st.settings.set(s);
    });
    assert.deepEqual(await startPlan("disp"), { ok: true });
    await waitLatestManagerRun();
    assert.equal(capSbx.length, 1);
    const reqSbx = capSbx[0] as {
      kind: string; cwd: string; permission: string; addDirs: string[]; prompt: string;
      agySettings?: string; env?: Record<string, string>;
      mcp?: { servers: Record<string, { env?: Record<string, string> }> };
    };
    assert.equal(reqSbx.kind, "manager");
    assert.equal(reqSbx.cwd, await neutralCwd());
    assert.equal(reqSbx.permission, "sandbox");
    assert.deepEqual(reqSbx.addDirs, []);
    assert.ok(reqSbx.prompt.includes(path.resolve(dispProj)) && reqSbx.prompt.includes("git -C"), "sandbox agy manager prompt includes managerSandboxNote");
    assert.deepEqual(reqSbx.env, collabEnv({ role: "manager", agent: "manager", project: "disp", run: "plan" }));
    assert.deepEqual(reqSbx.mcp?.servers.collab?.env, reqSbx.env, "writeManagerMcpConfig env matches collabEnv");
    assert.ok(reqSbx.agySettings, "agy manager must pass agySettings");
    const sbxMgrJson = JSON.parse(readFileSync(reqSbx.agySettings!, "utf8")) as { permissions: { allow?: string[]; deny?: string[] } };
    assert.ok(sbxMgrJson.permissions.allow?.includes("mcp(collab/*)"));
    assert.ok(sbxMgrJson.permissions.allow?.includes("mcp(context7/*)"));
    assert.ok(sbxMgrJson.permissions.allow?.includes("read_url(custom-mgr.test)"));
    assert.ok(sbxMgrJson.permissions.allow?.includes("read_url(registry.npmjs.org)"));
    assert.ok(sbxMgrJson.permissions.allow?.includes(`write_file(${path.resolve(dispProj)})`));
    assert.ok(sbxMgrJson.permissions.allow?.includes(`write_file(${path.resolve(path.join(COLLAB_DIR, "worktrees"))})`));
    assert.ok(sbxMgrJson.permissions.allow?.includes(`write_file(${path.resolve(COLLAB_DIR)})`));
    assert.equal(sbxMgrJson.permissions.deny, undefined);

    // 3. agy manager in full mode: normal cwd + addDirs, no sandbox note, settings only has mcp(collab/*)
    const capFull: Record<string, unknown>[] = [];
    setEnginesForTest([
      realClaude,
      {
        ...realAgy,
        managerSetup: { status: async () => ({ state: "ok" as const, legacy: [] }), install: async () => undefined },
        run: makeFakeRun(capFull, "planned") as never
      },
      realCodex,
      realOpencode
    ]);
    await write("smoke", undefined, st => {
      const s = st.settings.get();
      s.permission = "full";
      s.context7 = false;
      s.manager = { engine: "agy", model: "gemini-4-neon-high" };
      st.settings.set(s);
    });
    assert.deepEqual(await startPlan("disp"), { ok: true });
    await waitLatestManagerRun();
    assert.equal(capFull.length, 1);
    const reqFull = capFull[0] as {
      cwd: string; permission: string; addDirs: string[]; prompt: string;
      agySettings?: string; env?: Record<string, string>;
    };
    assert.equal(reqFull.cwd, dispProj);
    assert.equal(reqFull.permission, "full");
    assert.deepEqual(reqFull.addDirs, [COLLAB_DIR]);
    assert.ok(!reqFull.prompt.includes("neutral read-only folder"));
    assert.deepEqual(reqFull.env, collabEnv({ role: "manager", agent: "manager", project: "disp", run: "plan" }));
    assert.deepEqual(JSON.parse(readFileSync(reqFull.agySettings!, "utf8")), { permissions: { allow: ["mcp(collab/*)"] } });

    // 4. non-agy manager (codex) under permission=full keeps permission="edits" and only adds env
    const capCodex: Record<string, unknown>[] = [];
    setEnginesForTest([
      realClaude,
      realAgy,
      { ...realCodex, run: makeFakeRun(capCodex, "planned") as never },
      realOpencode
    ]);
    await write("smoke", undefined, st => {
      const s = st.settings.get();
      s.permission = "full";
      s.manager = { engine: "codex", model: "gpt-5.5" };
      st.settings.set(s);
    });
    assert.deepEqual(await startPlan("disp"), { ok: true });
    await waitLatestManagerRun();
    assert.equal(capCodex.length, 1);
    const reqCodex = capCodex[0] as { cwd: string; permission: string; addDirs: string[]; agySettings?: string; env?: Record<string, string> };
    assert.equal(reqCodex.cwd, dispProj);
    assert.equal(reqCodex.permission, "edits");
    assert.deepEqual(reqCodex.addDirs, [COLLAB_DIR]);
    assert.equal(reqCodex.agySettings, undefined);
    assert.deepEqual(reqCodex.env, collabEnv({ role: "manager", agent: "manager", project: "disp", run: "plan" }));

    // 5. agy interview: never checks managerSetup, passes interview agySettings + collabEnv
    let ivSetupCalls = 0;
    const capIv: Record<string, unknown>[] = [];
    const ivReply = JSON.stringify({
      kind: "questions",
      questions: [
        { id: "q1", header: "H1", text: "T1?", multi: false, options: [{ label: "A" }, { label: "B" }] },
        { id: "q2", header: "H2", text: "T2?", multi: false, options: [{ label: "X" }, { label: "Y" }] }
      ]
    });
    setEnginesForTest([
      realClaude,
      {
        ...realAgy,
        managerSetup: { status: async () => { ivSetupCalls++; return { state: "missing" as const, legacy: [] }; }, install: async () => undefined },
        run: makeFakeRun(capIv, ivReply) as never
      },
      realCodex,
      realOpencode
    ]);
    await write("smoke", undefined, st => {
      const s = st.settings.get();
      s.manager = { engine: "agy", model: "gemini-4-neon-high" };
      st.settings.set(s);
      const p = st.projects.get("disp")!;
      const now = new Date().toISOString();
      p.interview = { status: "asking", turns: [], startedAt: now, updatedAt: now };
      st.projects.put("disp", p);
    });
    assert.deepEqual(await startInterviewTurn("disp"), { ok: true });
    await waitLatestManagerRun();
    assert.equal(ivSetupCalls, 0, "managerSetupError must not be called for interview");
    assert.equal(capIv.length, 1);
    const reqIv = capIv[0] as { kind: string; agySettings?: string; env?: Record<string, string> };
    assert.equal(reqIv.kind, "interview");
    assert.deepEqual(reqIv.env, collabEnv({ role: "manager", agent: "manager" }));
    assert.ok(reqIv.agySettings, "agy interview must pass agySettings");
    assert.deepEqual(JSON.parse(readFileSync(reqIv.agySettings!, "utf8")), {
      permissions: { deny: ["write_file(*)", "command(*)", "mcp(collab/*)"] }
    });
  } finally {
    setEnginesForTest(null);
    resetManagerBackoffForTest();
    await write("smoke", undefined, st => { st.settings.set(prevSettings); });
  }
}

// Task 5 (opencode-any-manager): modelsReport summary for 50+ model engines and per-engine full list
{
  const { getEngine, setEnginesForTest } = await import("../dist/engines/index.js");
  const { defaultSettings } = await import("../dist/store.js");
  const { modelsReport } = await import("../dist/models.js");
  assert.equal(typeof modelsReport, "function", "modelsReport must be exported from src/models.ts");

  const models60 = Array.from({ length: 60 }, (_, i) => ({ id: `m-${i}`, name: `Model ${i}` }));
  const models49 = Array.from({ length: 49 }, (_, i) => ({ id: `s-${i}`, name: `Small ${i}` }));
  const models50 = Array.from({ length: 50 }, (_, i) => ({ id: `b-${i}`, name: `Boundary ${i}` }));
  const models400 = Array.from({ length: 400 }, (_, i) => {
    const id = `prov/model-${String(i).padStart(3, "0")}-${"x".repeat(25)}`;
    return { id, name: id };
  });
  assert.ok(models400.every(m => m.id.length === 40 && m.name === m.id), "400 test models have 40-char ids with name === id");
  const realClaude = getEngine("claude")!;
  const realOpencode = getEngine("opencode")!;
  try {
    setEnginesForTest([
      realClaude,
      { ...realOpencode, id: "fake60", label: "Fake60" },
      { ...realOpencode, id: "fake49", label: "Fake49" },
      { ...realOpencode, id: "fake50", label: "Fake50" },
      { ...realOpencode, id: "fake400", label: "Fake400" }
    ]);
    const s = defaultSettings();
    s.team["2"] = { engine: "fake60", model: "m-7" };
    s.team["3"] = { engine: "fake60", model: "m-15#high" };
    s.manager = { engine: "fake60", model: "m-42" };

    const rep = modelsReport({ fake60: models60 }, s);
    const fake60Lines = rep.split("\n").filter(l => l.startsWith("- fake60:"));
    assert.equal(fake60Lines.length, 3, "only team + manager used models are listed for 60-model engine: " + fake60Lines.join(" | "));
    assert.ok(rep.includes("- fake60:m-7 - Model 7 (Fake60)"), "team level model listed");
    assert.ok(rep.includes("- fake60:m-15 - Model 15 (Fake60)"), "team level model with effort suffix matched");
    assert.ok(rep.includes("- fake60:m-42 - Model 42 (Fake60)"), "manager model listed");
    assert.ok(rep.includes('- Fake60: 60 models; call collab_list_models with engine: "fake60" for the full list'), "summary line matches exact wording");
    assert.ok(rep.includes("# Team") && rep.includes("(agy models could not be listed") && rep.includes("Set level (1-6) in collab_create_task"), "keeps team table, agy notice, and closing hint");

    const boundary = modelsReport({ fake49: models49, fake50: models50 }, defaultSettings());
    assert.equal(boundary.split("\n").filter(l => l.startsWith("- fake49:")).length, 49, "49 models listed in full");
    assert.ok(!boundary.includes("49 models;"), "no summary for <50 models");
    assert.equal(boundary.split("\n").filter(l => l.startsWith("- fake50:")).length, 0, "50 models summarized when none used");
    assert.ok(boundary.includes('- Fake50: 50 models; call collab_list_models with engine: "fake50" for the full list'), "50 models triggers summary");

    const full = modelsReport({ fake60: models60, claude: [{ id: "sonnet", name: "Claude Sonnet" }] }, s, "fake60");
    assert.equal(full.split("\n").filter(l => l.startsWith("- fake60:")).length, 60, "engine filter returns all 60 lines");
    assert.ok(full.split("\n").includes("- fake60:m-7 - Model 7"), "engine mode keeps - <name> when name differs from id and drops (Label)");
    assert.ok(!full.includes("(Fake60)"), "engine mode omits (Label) suffix");
    assert.ok(!full.includes("60 models;"), "engine filter omits summary line");
    assert.ok(!full.includes("claude:sonnet"), "engine filter returns only requested engine");
    assert.ok(!full.includes("# Team"), "engine filter returns only the model list");

    const full400 = modelsReport({ fake400: models400 }, s, "fake400");
    assert.ok(full400.length < 25_000, `400-model engine list stays under 25,000 chars (got ${full400.length})`);
    for (const m of models400) assert.ok(full400.includes(m.id), `400-model engine list contains ${m.id}`);
    assert.ok(full400.split("\n").includes(`- fake400:${models400[0]!.id}`), "engine mode omits duplicate name and (Label) when name === id");

    const sameNameDefault = modelsReport({ fake400: [models400[0]!] }, defaultSettings());
    assert.ok(sameNameDefault.split("\n").includes(`- fake400:${models400[0]!.id} (Fake400)`), "default mode omits duplicate name but keeps (Label)");
  } finally {
    setEnginesForTest(null);
  }
}

await import("./engines-smoke.ts");
await import("./engines-opencode.ts");

console.error("Smoke test passed");
