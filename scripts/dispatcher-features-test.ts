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
import type { Task } from "../src/store.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-feat-"));
process.env.COLLAB_DIR = dir;

const { setStoreRole, read, write } = await import("../src/db/tx.js");
setStoreRole("dashboard");
const { claudeEngine, setEnginesForTest } = await import("../src/engines/index.js");
const { startDispatcher } = await import("../src/dispatcher.js");
const { saveSkill } = await import("../src/skills.js");

const waitFor = async (what: string, fn: () => Promise<boolean>, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error("timed out waiting for " + what);
};
let groups = 0;

const requests: RunRequest[] = [];
const output = "done";
const engine = (id: string, permissions: string[]) => ({
  ...claudeEngine, id, label: id, canManage: true, mcp: false, figma: false, managerSetup: undefined, permissions,
  models: async () => [{ id: "m", name: "m" }, { id: "big", name: "big" }],
  validModel: (m: string) => m === "m" || m === "big",
  status: async () => ({ state: "ready" as const }),
  run: (req: RunRequest) => {
    requests.push(req);
    const text = output;
    return { child: spawn(process.execPath, ["-e", ""], { stdio: ["ignore", "pipe", "pipe"] }), read: () => text, result: async () => text };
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

setEnginesForTest(null);
console.log(`dispatcher-features-test: ${groups} groups passed`);
process.exit(0);
