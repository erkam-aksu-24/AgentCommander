/**
 * What the dispatcher hands to an engine: agent profiles (model, permission, instructions, skills).
 * Separate from dispatcher-test.ts so both can run at the same time.
 * Run: npx tsx scripts/dispatcher-features-test.ts   (needs git on PATH; uses a temp COLLAB_DIR and fake engines, starts no real agent)
 */
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RunRequest } from "../src/engines/types.js";
import type { Memory, MemorySettings, Task } from "../src/store.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-feat-"));
process.env.COLLAB_DIR = dir;

const { setStoreRole, read, write } = await import("../src/db/tx.js");
setStoreRole("dashboard");
const { claudeEngine, setEnginesForTest } = await import("../src/engines/index.js");
const { addMemory, memoryScope } = await import("../src/memory.js");
const { memorySettings } = await import("../src/memory-config.js");
const { startDispatcher, startInterviewTurn, startPlan } = await import("../src/dispatcher.js");
const { saveSkill } = await import("../src/skills.js");
const { handles, managerActive } = await import("../src/dispatch/state.js");

const waitFor = async (what: string, fn: () => Promise<boolean>, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error("timed out waiting for " + what);
};
let groups = 0;

const requests: RunRequest[] = [];
/** What the fake engines answer, per kind of run (the memory agent runs as "interview"). */
const output: Record<RunRequest["kind"], string> = { worker: "done", manager: "done", interview: "done" };
const engine = (id: string, permissions: string[]) => ({
  ...claudeEngine, id, label: id, canManage: true, mcp: false, figma: false, managerSetup: undefined, permissions,
  models: async () => [{ id: "m", name: "m" }, { id: "big", name: "big" }],
  validModel: (m: string) => m === "m" || m === "big",
  status: async () => ({ state: "ready" as const }),
  run: (req: RunRequest) => {
    requests.push(req);
    const text = output[req.kind];
    // a memory run stays alive for a moment, so the group below can look at the dispatcher while it runs
    return { child: spawn(process.execPath, ["-e", req.kind === "interview" ? "setTimeout(() => {}, 1500)" : ""], { stdio: ["ignore", "pipe", "pipe"] }), read: () => text, result: async () => text };
  }
});
setEnginesForTest([engine("fake", ["edits", "full"]), engine("boxed", ["edits", "sandbox", "full"])] as never);

const proj = path.join(dir, "proj");
mkdirSync(proj, { recursive: true });
const git = (...a: string[]) => execFileSync("git", a, { cwd: proj, stdio: "ignore" });
git("init", "-q", "-b", "main"); git("config", "user.email", "t@example.invalid"); git("config", "user.name", "t");
writeFileSync(path.join(proj, "a.txt"), "base\n");
git("add", "-A"); git("commit", "-q", "-m", "base");

await write("test", "system", st => {
  st.projects.put("p", { name: "p", path: proj, git: true });
  const slot = { engine: "fake", model: "m" };
  st.settings.set({ ...st.settings.get(), team: Object.fromEntries([1, 2, 3, 4, 5, 6].map(l => [String(l), { ...slot }])), fallback: {}, manager: slot, autoReview: false, parallel: 1, worktrees: false, workerCommands: ["npm test"] });
});
const add = (o: Partial<Task>) => write("test", "system", st => {
  const now = new Date().toISOString();
  return st.tasks.insert({ title: "t", description: "", status: "todo", project: "p", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [], ...o }).id;
});
/** Runs one task to review and returns what its engine was asked to do. */
const runTask = async (o: Partial<Task>) => {
  const before = requests.length, id = await add(o);
  await waitFor(`task ${id} in review`, async () => (await read(st => st.tasks.get(id)))!.status === "review");
  assert.equal(requests.length, before + 1);
  return { id, req: requests.at(-1)! };
};
startDispatcher(m => console.error(m));

// ---------------------------------------------------------------- agent profiles ----
{
  await saveSkill("test", { name: "titiz-beceri", content: "Read twice.", description: "careful" });
  await write("test", "system", st => {
    const s = st.settings.get();
    s.profiles = {
      titiz: { name: "titiz", engine: "fake", model: "big", permission: "edits", skills: ["titiz-beceri"], instructions: "Always write the test first.", createdAt: "" },
      kutulu: { name: "kutulu", engine: "boxed", model: "m", skills: [], createdAt: "" }
    };
    s.team["2"]!.profile = "titiz";
    st.settings.set(s);
    st.teams.put("ui", { name: "ui", skills: [], startAfter: [], talksTo: [], createdAt: "", profile: "kutulu" });
  });
  const plain = (await runTask({ level: 3 })).req;
  assert.deepEqual([plain.model, plain.permission, plain.workerCommands], ["m", "sandbox", ["npm test"]], "without a profile nothing changes");
  assert.doesNotMatch(plain.prompt, /Your role/);
  const { id, req } = await runTask({ level: 2 });
  assert.deepEqual([req.model, req.permission, req.workerCommands ?? []], ["big", "edits", []], "the profile's permission replaces the general one");
  assert.match(req.prompt, /## Your role: "titiz"\nAlways write the test first\./);
  assert.match(req.prompt, /## Skill: titiz-beceri\nRead twice\./);
  assert.match((await read(st => st.tasks.get(id)))!.log[0]!.note, /"titiz" profili/);
  const team = await runTask({ level: 2, team: "ui" });
  assert.equal((await read(st => st.runs.list({ kind: "worker", taskId: team.id })))[0]!.model, "boxed:m", "the team's profile goes before the level's");
  assert.equal(team.req.permission, "sandbox", "no own permission: the general mode");
  groups++;
}

// ---------------------------------------------------------------- memory ----
{
  const other = path.join(dir, "other");
  mkdirSync(other, { recursive: true });
  await write("test", "system", st => { st.projects.put("q", { name: "q", path: other, git: false }); });
  const scope = (await read(st => memoryScope(st, "p")))!;
  const records = () => read(st => st.memories.list({ project: scope }));
  const agentCalls = () => requests.filter(r => r.kind === "interview");
  /** Said to "all", so that no chat run starts. */
  const say = (text: string) => write("you", "human", st => st.messages.insert({ from: "you", to: "all", project: "p", text, at: new Date().toISOString() }).id);
  const memory = (patch: Partial<MemorySettings>) => write("test", "system", st => {
    const s = st.settings.get();
    s.memory = { ...memorySettings(s), ...patch };
    st.settings.set(s);
  });

  // rules: no agent set
  const asked = "Raporlar her zaman CSV olarak dışa aktarılsın";
  const message = await say(asked);
  const finished = await add({ title: "Rapor ekranını ekle", status: "done", log: [{ by: "w", at: new Date().toISOString(), note: "Testler geçti" }] });
  await waitFor("records by the rules", async () => (await records()).length === 2);
  const [request, result] = (await records()).sort((a, b) => a.kind.localeCompare(b.kind));
  assert.deepEqual([request!.kind, request!.origin, request!.text], ["request", "user", asked]);
  assert.deepEqual(request!.sources.map(s => [s.type, s.id]), [["message", message]]);
  assert.deepEqual([result!.kind, result!.origin, result!.text], ["result", "agent", `#${finished} Rapor ekranını ekle — Testler geçti`]);
  assert.equal(agentCalls().length, 0, "the rules need no engine");

  // worker prompt
  const title = "Raporları CSV dışa aktar";
  assert.match((await runTask({ title })).req.prompt, /## Memory[^\n]*\nFrom the user:\n- \[request\] Raporlar her zaman CSV olarak dışa aktarılsın/);
  assert.doesNotMatch((await runTask({ title, project: "q" })).req.prompt, /## Memory|her zaman CSV olarak/, "another project's records stay out");

  // rules reach the workers they are for; a project's own rule takes the place of the general one
  const rules = await write("test", "system", st => {
    const rule = (project: string | null, text: string, extra: Partial<Memory> = {}) =>
      addMemory(st, { project, kind: project === null ? "preference" : "constraint", text, origin: "user", sources: [{ type: "panel", id: 0 }], ...extra })!.id;
    const general = rule(null, "Yorumlar Türkçe yazılır");
    return [general, rule(null, "Önce test yaz", { target: { role: "worker", levels: [5, 6] } }), rule(scope, "Yorumlar İngilizce yazılır", { overrides: general })];
  });
  const easy = (await runTask({ title: "Kolay iş", level: 2 })).req.prompt, hard = (await runTask({ title: "Zor iş", level: 5 })).req.prompt;
  for (const prompt of [easy, hard]) {
    assert.match(prompt, /## Memory[^\n]*\nRules of this project[^\n]*\n- \[constraint\] Yorumlar İngilizce yazılır\n/);
    assert.doesNotMatch(prompt, /Yorumlar Türkçe/, "the general rule is replaced here");
  }
  assert.match(hard, /\n- \[preference\] Önce test yaz\n/);
  assert.doesNotMatch(easy, /Önce test yaz/, "a rule for levels 5 and 6");
  assert.match((await runTask({ title: "Diğer projede iş", project: "q", level: 2 })).req.prompt, /\n- \[preference\] Yorumlar Türkçe yazılır\n/);
  await write("test", "system", st => { for (const id of rules) st.memories.delete(id); });
  await memory({ enabled: false });
  assert.doesNotMatch((await runTask({ title })).req.prompt, /## Memory/, "memory off");

  // agent run
  const said = "Ödeme sayfasında kart bilgisi hiçbir zaman saklanmasın", quote = "kart bilgisi hiçbir zaman saklanmasın";
  output.interview = JSON.stringify({ add: [{ kind: "constraint", text: "Kart bilgisi saklanmaz.", sources: [{ ref: "REF", quote }] }], update: [], merge: [], stale: [] });
  await memory({ enabled: true, agent: { engine: "fake", model: "big" }, everyMessages: 1, minIntervalMinutes: 0 });
  await write("you", "human", st => {
    const id = st.messages.insert({ from: "you", to: "all", project: "p", text: said, at: new Date().toISOString() }).id;
    output.interview = output.interview.replace("REF", `m${id}`); // the answer names the message before the dispatcher can see it
  });
  await waitFor("the memory agent", async () => [...handles.values()].some(h => h.kind === "memory"));
  assert.equal(managerActive(), false, "the manager's slot stays free");
  const runs = () => read(st => st.runs.list({ kind: "memory" }));
  await waitFor("the agent's summary", async () => (await runs())[0]?.output.startsWith("Hafıza güncellendi") === true);
  assert.equal(agentCalls().length, 1);
  const call = agentCalls()[0]!;
  assert.equal(call.model, "big");
  assert.deepEqual(JSON.parse(call.schema!).required, ["add", "update", "merge", "stale"]);
  assert.ok(call.prompt.includes(said));
  const learned = (await records()).find(m => m.kind === "constraint")!;
  assert.deepEqual([learned.text, learned.origin, learned.sources[0]!.quote], ["Kart bilgisi saklanmaz.", "user", quote]);
  const [run] = await runs();
  assert.deepEqual([run!.project, run!.status, run!.output], ["p", "ok", "Hafıza güncellendi: 1 yeni, 0 düzeltildi, 0 birleştirildi, 0 eskidi, 0 reddedildi."]);

  // fallback: two answers that are not JSON, then the rules
  output.interview = "I could not do that.";
  const again = "Giriş ekranında şifre en az on karakter olsun";
  await say(again);
  await waitFor("the message recorded by the rules", async () => (await records()).some(m => m.text === again), 40_000);
  const fallen = (await records()).find(m => m.text === again)!;
  assert.deepEqual([fallen.kind, fallen.origin], ["request", "user"]);
  assert.equal(agentCalls().length, 3, "two tries for the second message, no third");
  assert.deepEqual((await runs()).map(r => r.project), ["p", "p", "p"]);

  await write("test", "system", st => { const s = st.settings.get(); delete s.memory; st.settings.set(s); });
  output.interview = "done";
  groups++;
}

// ---------------------------------------------------------------- archived projects ----
{
  const folder = path.join(dir, "arsivlik-klasor");
  mkdirSync(folder, { recursive: true });
  const at = new Date().toISOString();
  const archive = (name: string, on: boolean) => write("test", "system", st => {
    const p = st.projects.get(name)!;
    if (on) p.archivedAt = at; else delete p.archivedAt;
    st.projects.put(name, p);
  });
  const recorded = async (name: string, text: string) => {
    const scope = (await read(st => memoryScope(st, name)))!;
    return (await read(st => st.memories.list({ project: scope }))).some(m => m.text === text);
  };

  // memory: what was said in an archived project waits until it is restored
  await archive("q", true);
  const held = "Sevk fişleri her zaman iki nüsha basılsın", free = "Sunucu saati her zaman UTC olsun";
  await write("you", "human", st => {
    for (const [project, text] of [["q", held], ["p", free]] as const) st.messages.insert({ from: "you", to: "all", project, text, at });
  });
  await waitFor("the active project's record", () => recorded("p", free));
  assert.equal(await recorded("q", held), false, "no record for an archived project");
  await archive("q", false);
  await waitFor("the restored project's record", () => recorded("q", held));

  // chat: the archived conversation is not answered, the general one is told nothing about the archived project
  await write("test", "system", st => {
    st.projects.put("arsivlik", { name: "arsivlik", path: folder, git: false, archivedAt: at, interview: { status: "thinking", turns: [], startedAt: at, updatedAt: at } });
    st.teams.put("gizli-takim", { name: "gizli-takim", project: "arsivlik", skills: [], startAfter: [], talksTo: [], createdAt: "" });
  });
  await add({ title: "gizli-gorev", project: "arsivlik", status: "done" });
  const before = requests.length;
  await write("you", "human", st => {
    st.messages.insert({ from: "you", to: "manager", project: "arsivlik", text: "Arşivden soru", at });
    st.messages.insert({ from: "you", to: "manager", text: "Genel durum nedir", at });
  });
  await waitFor("the general chat reply", async () => (await read(st => st.messages.query({ conversation: null, from: "manager" }))).length > 0 && !managerActive());
  const chats = requests.slice(before).filter(r => r.kind === "manager");
  assert.equal(chats.length, 1, "only the general conversation is answered");
  assert.ok(chats[0]!.prompt.includes("Genel durum nedir") && chats[0]!.prompt.includes(proj));
  assert.doesNotMatch(chats[0]!.prompt, /arsivlik|gizli-gorev|gizli-takim|Arşivden soru/);
  assert.ok(![chats[0]!.cwd, ...chats[0]!.addDirs].includes(folder), "no access to the archived folder");

  // plan and interview refuse an archived project
  const refused = { ok: false, error: "arsivlik arşivde. Önce arşivden çıkarın." };
  assert.deepEqual(await startPlan("arsivlik"), refused);
  assert.deepEqual(await startInterviewTurn("arsivlik"), refused);
  assert.equal((await read(st => st.runs.list({ project: "arsivlik" }))).length, 0);

  // archived while an interview turn runs: its unreadable answer starts no further run
  await archive("arsivlik", false);
  await waitFor("the chat in the restored project", async () => (await read(st => st.messages.query({ conversation: "arsivlik", from: "manager" }))).length > 0 && !managerActive());
  output.interview = "not json";
  assert.equal((await startInterviewTurn("arsivlik")).ok, true);
  await archive("arsivlik", true);
  await waitFor("the interview turn to end", async () => !managerActive() && (await read(st => st.projects.get("arsivlik")))!.interview!.status !== "thinking");
  assert.equal((await read(st => st.runs.list({ kind: "interview", project: "arsivlik" }))).length, 1, "no chained run");
  assert.equal((await read(st => st.projects.get("arsivlik")))!.interview!.error, refused.error);
  output.interview = "done";
  groups++;
}

setEnginesForTest(null);
console.log(`dispatcher-features-test: ${groups} groups passed`);
process.exit(0);
