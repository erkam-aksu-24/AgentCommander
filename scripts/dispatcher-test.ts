/**
 * Dispatcher reliability: single manager slot, worker retry/timeout semantics, worktree lifecycle + merge verification, process trees.
 * Run: npx tsx scripts/dispatcher-test.ts   (needs git on PATH; uses a temp COLLAB_DIR and fake engines, starts no real agent)
 */
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-disp-"));
process.env.COLLAB_DIR = dir;

const { setStoreRole, read, write } = await import("../src/db/tx.js");
setStoreRole("dashboard");
const { claudeEngine, setEnginesForTest } = await import("../src/engines/index.js");
const { spawnBuilt } = await import("../src/engines/spawn.js");
const disp = await import("../src/dispatcher.js");
const { worktreeAction, sweepWorktrees, abortCollabMerge, isManagedWorktree, worktreesRoot } = await import("../src/worktrees.js");
const { killTree, killStaleRun } = await import("../src/proctree.js");

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
const waitFor = async (what: string, fn: () => Promise<boolean> | boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(50); }
  throw new Error("timed out waiting for " + what);
};
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const gitOk = (cwd: string, ...args: string[]) => { try { git(cwd, ...args); return true; } catch { return false; } };
let groups = 0;

// ---------------------------------------------------------------- fake engine ----
type Behaviour = { code: number; out: string; delayMs?: number };
let behaviour: Behaviour = { code: 0, out: "ok" };
const spawned: string[] = [];
const fake = {
  ...claudeEngine, id: "fake", label: "Fake", canManage: true, mcp: false, figma: false, managerSetup: undefined,
  models: async () => [{ id: "m", name: "m" }],
  validModel: () => true,
  status: async () => ({ state: "ready" as const }),
  run: (req: { kind: string }) => {
    spawned.push(req.kind);
    const b = behaviour;
    const child = spawn(process.execPath, ["-e", `setTimeout(() => process.exit(${b.code}), ${b.delayMs ?? 0})`], { stdio: ["ignore", "pipe", "pipe"] });
    return { child, read: () => b.out, result: async () => b.out };
  }
};
setEnginesForTest([fake as never]);

const proj = path.join(dir, "proj");
mkdirSync(proj, { recursive: true });
git(proj, "init", "-q", "-b", "main");
git(proj, "config", "user.email", "t@example.invalid");
git(proj, "config", "user.name", "t");
writeFileSync(path.join(proj, "a.txt"), "base\n");
git(proj, "add", "-A"); git(proj, "commit", "-q", "-m", "base");

await write("test", "system", st => {
  st.projects.put("p", { name: "p", path: proj, git: true, brief: "x" });
  const s = st.settings.get();
  s.paused = true; s.autoReview = false; s.parallel = 1; s.worktrees = false; s.manager = { engine: "fake", model: "m" };
  st.settings.set(s);
});

// ---------------------------------------------------------------- 1. single manager slot ----
{
  behaviour = { code: 0, out: "planned", delayMs: 300 };
  await write("test", "system", st => { const s = st.settings.get(); s.paused = false; st.settings.set(s); });
  // both calls pass their first check synchronously: only the slot taken before the first await keeps them apart
  const [a, b] = await Promise.all([disp.startPlan("p"), disp.startPlan("p")]);
  assert.equal([a, b].filter(r => r.ok).length, 1, "exactly one concurrent plan may start: " + JSON.stringify([a, b]));
  assert.equal(disp.managerActive(), true);
  await waitFor("plan run to finish", () => !disp.managerActive());
  // an early return (paused) releases the slot
  await write("test", "system", st => { const s = st.settings.get(); s.paused = true; st.settings.set(s); });
  assert.equal((await disp.startPlan("p")).ok, false);
  assert.equal(disp.managerActive(), false, "slot released on early return");
  assert.equal((await disp.startPlan("nope")).ok, false);
  assert.equal(disp.managerActive(), false, "slot released for an unknown project");
  assert.equal(spawned.filter(k => k === "manager").length, 1);
  groups++;
}

// ---------------------------------------------------------------- 2. worker retries ----
{
  behaviour = { code: 1, out: "SyntaxError: boom" };
  const t = await write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title: "retry me", description: "", status: "todo", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] });
  });
  const perm = await write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title: "denied", description: "", status: "blocked", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] });
  });
  await write("test", "system", st => { const s = st.settings.get(); s.paused = false; st.settings.set(s); });
  disp.startDispatcher(() => undefined);
  await waitFor("first failure back to todo", async () => (await read(st => st.tasks.get(t.id)))!.log.some(e => /Deneme 1\/3/.test(e.note)));
  await waitFor("three failures → blocked", async () => (await read(st => st.tasks.get(t.id)))!.status === "blocked", 30_000);
  const done = (await read(st => st.tasks.get(t.id)))!;
  assert.ok(done.log.some(e => /Deneme 2\/3/.test(e.note)), "second attempt retried");
  assert.ok(done.log.some(e => /3 deneme sonuçsuz kaldı/.test(e.note)), "blocked after the third attempt");
  assert.equal(await read(st => st.runs.attempts(t.id, 0)), 3);
  // a refused permission is not retried
  behaviour = { code: 1, out: "Error: EACCES: permission denied, open '/x'" };
  await write("test", "system", st => { st.tasks.update(perm.id, { status: "todo" }); });
  await waitFor("permission failure → blocked", async () => {
    const x = (await read(st => st.tasks.get(perm.id)))!;
    return x.status === "blocked" && x.log.length > 1;
  });
  assert.equal(await read(st => st.runs.attempts(perm.id, 0)), 1, "no retry after a permission failure");
  await write("test", "system", st => { const s = st.settings.get(); s.paused = true; st.settings.set(s); });
  groups++;
}

// ---------------------------------------------------------------- 3. worktree lifecycle + merge verification ----
{
  assert.equal(worktreeAction({ id: 5 }, undefined, undefined), "retire");
  assert.equal(worktreeAction({ id: 5 }, { status: "done" }, 9), "retire");
  assert.equal(worktreeAction({ id: 9 }, { status: "done" }, 9), "verify");
  for (const s of ["review", "todo", "blocked", "in_progress"] as const) assert.equal(worktreeAction({ id: 9 }, { status: s }, 9), "keep");
  assert.equal(isManagedWorktree(worktreesRoot()), false);
  assert.equal(isManagedWorktree(proj), false);
  assert.equal(isManagedWorktree(path.join(worktreesRoot(), "x")), true);

  const mkTree = (name: string, commit: boolean, dirty = false) => {
    const wt = path.join(worktreesRoot(), name);
    mkdirSync(worktreesRoot(), { recursive: true });
    git(proj, "worktree", "add", "-q", "-b", `collab/${name}`, wt);
    if (commit) { writeFileSync(path.join(wt, `${name}.txt`), name); git(wt, "add", "-A"); git(wt, "commit", "-q", "-m", name); }
    if (dirty) writeFileSync(path.join(wt, `${name}-dirty.txt`), "wip");
    return wt;
  };
  const addTask = (status: "done" | "review" | "todo") => write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title: "wt " + status, description: "", status, project: "p", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  });
  const addRun = (taskId: number, wt: string, name: string) => write("test", "system", st => st.runs.insert({
    taskId, agent: "w", model: "fake:m", engine: "fake", kind: "worker", project: "p", startedAt: new Date().toISOString(), status: "ok", workdir: wt, branch: `collab/${name}`, output: "x"
  }).id);

  // done + merged → removed, branch deleted
  const tMerged = await addTask("done");
  const wMerged = mkTree("merged", true);
  await addRun(tMerged, wMerged, "merged");
  git(proj, "merge", "-q", "--no-ff", "-m", "m", "collab/merged");
  // done but not merged → kept, flagged once
  const tUnmerged = await addTask("done");
  const wUnmerged = mkTree("unmerged", true);
  await addRun(tUnmerged, wUnmerged, "unmerged");
  // done, merged, but uncommitted changes left → flagged
  const tDirty = await addTask("done");
  const wDirty = mkTree("dirtydone", false, true);
  await addRun(tDirty, wDirty, "dirtydone");
  // review → kept
  const tReview = await addTask("review");
  const wReview = mkTree("review", true);
  await addRun(tReview, wReview, "review");
  // superseded dirty run → snapshot commit on its branch, worktree removed, unmerged branch kept; the newer run is kept
  const tRetry = await addTask("todo");
  const wOld = mkTree("old", false, true);
  await addRun(tRetry, wOld, "old");
  const wNew = mkTree("new", true);
  await addRun(tRetry, wNew, "new");
  // deleted task → removed
  const tGone = await addTask("todo");
  const wGone = mkTree("gone", true);
  await addRun(tGone, wGone, "gone");
  await write("test", "system", st => { st.tasks.delete(tGone); });

  await sweepWorktrees(() => false);
  await sweepWorktrees(() => false); // idempotent: no second warning

  assert.equal(existsSync(wMerged), false, "merged worktree removed");
  assert.equal(gitOk(proj, "rev-parse", "--verify", "refs/heads/collab/merged"), false, "merged branch deleted");
  assert.equal(existsSync(wUnmerged), true, "unmerged worktree kept");
  assert.equal(gitOk(proj, "rev-parse", "--verify", "refs/heads/collab/unmerged"), true);
  assert.equal(existsSync(wDirty), true, "dirty done worktree kept");
  assert.equal(existsSync(wReview), true, "review worktree kept");
  assert.equal(existsSync(wOld), false, "superseded worktree removed");
  assert.equal(gitOk(proj, "rev-parse", "--verify", "refs/heads/collab/old"), true, "unmerged superseded branch kept");
  assert.match(git(proj, "show", "--stat", "collab/old"), /old-dirty\.txt/, "uncommitted work snapshotted onto its branch");
  assert.equal(existsSync(wNew), true, "latest run of a todo task kept");
  assert.equal(existsSync(wGone), false, "deleted task's worktree removed");
  assert.equal(existsSync(proj), true);

  const flagged = await read(st => [st.tasks.get(tUnmerged)!, st.tasks.get(tDirty)!, st.tasks.get(tMerged)!]);
  assert.equal(flagged[0].log.filter(e => e.note.startsWith("Birleştirme denetimi")).length, 1, "unmerged done task flagged exactly once");
  assert.match(flagged[0].log.at(-1)!.note, /birleştirilmemiş/);
  assert.match(flagged[1].log.at(-1)!.note, /commit edilmemiş/);
  assert.equal(flagged[2].log.length, 0, "merged task not flagged");
  assert.ok((await read(st => st.messages.query({ from: "dispatcher" }))).some(m => m.text.includes("Birleştirme denetimi")));

  // once the branch is merged by hand, the next sweep cleans up
  git(proj, "merge", "-q", "--no-ff", "-m", "m2", "collab/unmerged");
  await sweepWorktrees(() => false);
  assert.equal(existsSync(wUnmerged), false);
  groups++;
}

// ---------------------------------------------------------------- 4. unfinished manager merge is aborted ----
{
  const wt = path.join(worktreesRoot(), "conflict");
  git(proj, "worktree", "add", "-q", "-b", "collab/conflict", wt);
  writeFileSync(path.join(wt, "a.txt"), "branch\n"); git(wt, "commit", "-q", "-am", "branch side");
  writeFileSync(path.join(proj, "a.txt"), "main\n"); git(proj, "commit", "-q", "-am", "main side");
  assert.equal(gitOk(proj, "merge", "--no-ff", "collab/conflict"), false, "merge conflicts");
  assert.equal(gitOk(proj, "rev-parse", "-q", "--verify", "MERGE_HEAD"), true);
  assert.equal(await abortCollabMerge(proj), "collab/conflict");
  assert.equal(gitOk(proj, "rev-parse", "-q", "--verify", "MERGE_HEAD"), false, "merge aborted");
  // the user's own merge of a non-collab branch is left alone
  git(proj, "checkout", "-q", "-b", "feature", "HEAD~1");
  writeFileSync(path.join(proj, "a.txt"), "feature\n"); git(proj, "commit", "-q", "-am", "feature");
  git(proj, "checkout", "-q", "main");
  assert.equal(gitOk(proj, "merge", "--no-ff", "feature"), false);
  assert.equal(await abortCollabMerge(proj), null);
  assert.equal(gitOk(proj, "rev-parse", "-q", "--verify", "MERGE_HEAD"), true, "user merge untouched");
  git(proj, "merge", "--abort");
  groups++;
}

// ---------------------------------------------------------------- 5. process trees ----
if (process.platform !== "win32") {
  const p = spawnBuilt("sh", { args: ["-c", "sleep 60 & echo $!; wait"] }, dir, true);
  await waitFor("grandchild pid", () => /\d+/.test(p.stdout()));
  const grandchild = Number(/\d+/.exec(p.stdout())![0]);
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  assert.ok(alive(grandchild));
  killTree(p.child);
  await waitFor("grandchild killed with its group", () => !alive(grandchild), 5000);
  // startup recovery: only a live pid whose command line names the engine is killed; never our own process
  const stale = spawnBuilt("sh", { args: ["-c", "sleep 61; true"] }, dir, false);
  assert.equal(await killStaleRun(stale.child.pid, "claude"), false, "pid reuse guard: other command line");
  assert.equal(await killStaleRun(process.pid, "node"), false, "never our own pid");
  assert.equal(await killStaleRun(stale.child.pid, "sleep 61"), true);
  await waitFor("stale run killed", () => stale.child.exitCode !== null || stale.child.signalCode !== null, 5000);
  assert.equal(await killStaleRun(999_999_999, "sleep"), false, "gone pid");
  groups++;
}

setEnginesForTest(null);
console.log(`dispatcher-test: ${groups} groups passed`);
process.exit(0);
