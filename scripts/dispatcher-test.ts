/**
 * Dispatcher reliability: single manager slot, worker retry/timeout semantics, worktree lifecycle + merge verification, process trees,
 * worker auto-commit on the task branch, automatic checks (gate), an engine that is not installed, work sent back from review, final approval by the user, live progress of a Claude run, daily budgets.
 * Run: npx tsx scripts/dispatcher-test.ts   (needs git on PATH; uses a temp COLLAB_DIR and fake engines, starts no real agent)
 */
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, promises as fsp, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Store } from "../src/db/api.js";
import type { RunUsage } from "../src/store.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-disp-"));
process.env.COLLAB_DIR = dir;

const { setStoreRole, read, write } = await import("../src/db/tx.js");
setStoreRole("dashboard");
const { claudeEngine, setEnginesForTest } = await import("../src/engines/index.js");
const { spawnBuilt } = await import("../src/engines/spawn.js");
const disp = await import("../src/dispatcher.js");
const { worktreeAction, sweepWorktrees, abortCollabMerge, isManagedWorktree, worktreesRoot, commitWorkerChanges } = await import("../src/worktrees.js");
const { listLeftovers, expireFolders } = await import("../src/cleanup.js");
const { killTree, killStaleRun } = await import("../src/proctree.js");
const { addMessage } = await import("../src/chat.js");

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
type Behaviour = { code: number; out: string; delayMs?: number; /** file the fake engine writes into its working folder */ writeFile?: string; usage?: RunUsage };
let behaviour: Behaviour = { code: 0, out: "ok" };
const spawned: string[] = [];
const prompts: string[] = [];
const fake = {
  ...claudeEngine, id: "fake", label: "Fake", canManage: true, mcp: false, figma: false, managerSetup: undefined,
  models: async () => [{ id: "m", name: "m" }],
  validModel: () => true,
  status: async () => ({ state: "ready" as const }),
  run: (req: { kind: string; cwd: string; prompt: string }) => {
    spawned.push(req.kind); prompts.push(req.prompt);
    const b = behaviour;
    const writeJs = b.writeFile ? `require("node:fs").writeFileSync(${JSON.stringify(b.writeFile)}, "work\\n");` : "";
    const child = spawn(process.execPath, ["-e", `${writeJs}setTimeout(() => process.exit(${b.code}), ${b.delayMs ?? 0})`], { stdio: ["ignore", "pipe", "pipe"], ...(b.writeFile ? { cwd: req.cwd } : {}) });
    return { child, read: () => b.out, result: async () => b.out, usage: () => b.usage };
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

// ---------------------------------------------------------------- 4b. clean-up of leftovers ----
{
  const { cleanUp } = await import("../src/dispatcher.js");
  const DAY = 86_400_000;
  const old = new Date(Date.now() - 40 * DAY).toISOString();
  const live = () => false;
  const mk = async (name: string, status: "blocked" | "done" | "todo" | "review" | null, o: { at?: string; dirty?: boolean; taskId?: number } = {}) => {
    const wt = path.join(worktreesRoot(), name);
    const at = o.at ?? new Date().toISOString();
    const env = { ...process.env, GIT_COMMITTER_DATE: at, GIT_AUTHOR_DATE: at };
    git(proj, "worktree", "add", "-q", "-b", `collab/${name}`, wt);
    writeFileSync(path.join(wt, `${name}.txt`), name); git(wt, "add", "-A");
    execFileSync("git", ["commit", "-q", "-m", name], { cwd: wt, env });
    if (o.dirty) writeFileSync(path.join(wt, `${name}-wip.txt`), "wip");
    return write("test", "system", st => {
      const id = o.taskId ?? st.tasks.insert({ title: name, description: "", status: status ?? "todo", project: "p", assignee: null, createdBy: "t", createdAt: at, updatedAt: at, log: [] }).id;
      st.runs.insert({ taskId: id, agent: "w", model: "fake:m", engine: "fake", kind: "worker", project: "p", startedAt: at, endedAt: at, status: "ok", workdir: wt, branch: `collab/${name}`, output: "x" });
      if (!status) st.tasks.delete(id);
      return id;
    });
  };
  const names = async () => (await listLeftovers(live)).filter(l => l.branch.startsWith("collab/c-")).map(l => l.branch.slice(9) + ":" + l.reason).sort();
  const find = async (name: string) => (await listLeftovers(live)).find(l => l.branch === `collab/c-${name}`)!;
  const pick = (l: { project: string; branch: string; head: string }) => ({ project: l.project, branch: l.branch, head: l.head });
  const branchOk = (name: string) => gitOk(proj, "rev-parse", "--verify", "-q", `refs/heads/collab/c-${name}`);
  const log = async (id: number) => (await read(st => st.tasks.get(id)))!.log.map(e => e.note).join("\n");

  const first = await mk("c-first", "blocked");
  await mk("c-blocked", "blocked", { taskId: first, dirty: true });
  const done = await mk("c-done", "done", { at: old });
  const aged = await mk("c-aged", "blocked", { at: old, dirty: true });
  const open = await mk("c-open", "todo", { at: old });
  await mk("c-review", "review", { at: old });
  await mk("c-gone", null);
  git(proj, "branch", "collab/c-foreign"); // no run of ours made it
  const elsewhere = path.join(dir, "elsewhere"); // another data folder's worktree: never listed
  git(proj, "worktree", "add", "-q", "-b", "collab/c-elsewhere", elsewhere);
  assert.deepEqual(await names(), ["aged:blocked", "blocked:blocked", "done:unmerged", "first:replaced", "foreign:unknown", "gone:deleted"], "open and reviewed tasks and foreign worktrees are not listed");
  assert.deepEqual((await listLeftovers(() => true)).map(l => l.reason).filter(r => r !== "unknown"), [], "nothing of a task with a live run");
  const b = await find("blocked");
  assert.equal(b.taskId, first); assert.equal(b.commits, 1); assert.equal(b.dirty, true); assert.ok(b.folder);

  // folder only: the uncommitted work is on the branch, the branch stays
  assert.deepEqual(await cleanUp([pick(b)], "folder"), { removed: 1, failed: [] });
  assert.equal(existsSync(b.folder!), false);
  assert.match(git(proj, "show", "--stat", "collab/c-blocked"), /c-blocked-wip\.txt/);
  assert.match(await log(first), /Çalışma klasörü silindi/);
  // the list the user saw is stale now: the branch moved, so it is refused
  const stale = await cleanUp([pick(b)], "branch");
  assert.ok(stale !== "busy" && stale.removed === 0 && /bu arada değişti/.test(stale.failed[0]!.error));
  assert.ok(branchOk("blocked"));

  // with the branch: gone, but the noted commit brings everything back
  const d = await find("done");
  assert.deepEqual(await cleanUp([pick(d), pick(await find("gone")), pick(await find("blocked"))], "branch"), { removed: 3, failed: [] });
  assert.equal(branchOk("done"), false); assert.equal(branchOk("gone"), false); assert.equal(existsSync(d.folder!), false);
  const undo = /git branch (\S+) ([0-9a-f]{12})/.exec(await log(done))!;
  git(proj, "branch", undo[1]!, undo[2]!);
  assert.equal(git(proj, "rev-parse", "collab/c-done"), d.head);

  // a task reopened after the list was made keeps its work
  const f = await find("first");
  await write("test", "system", st => { st.tasks.update(first, { status: "todo" }); });
  const reopened = await cleanUp([pick(f)], "branch");
  assert.ok(reopened !== "busy" && reopened.removed === 0 && branchOk("first"));

  // age limit: only old folders, never branches, never open tasks
  assert.equal(await expireFolders(60, live), 0);
  assert.equal(await expireFolders(30, live), 1);
  assert.equal(existsSync(path.join(worktreesRoot(), "c-aged")), false);
  assert.match(git(proj, "show", "--stat", "collab/c-aged"), /c-aged-wip\.txt/);
  assert.equal(existsSync(path.join(worktreesRoot(), "c-open")), true);
  assert.match(await log(aged), /Çalışma klasörü silindi/);
  assert.ok((await read(st => st.messages.query({ from: "dispatcher" }))).some(m => m.text.includes("1 eski görev klasörü silindi")));
  assert.equal(await expireFolders(30, live), 0, "once");

  // a sweep in progress is waited for
  const { state } = await import("../src/dispatch/state.js");
  state.sweeping = true;
  assert.equal(await cleanUp([pick(await find("aged"))], "branch", 150), "busy");
  state.sweeping = false;
  await write("test", "system", st => { st.tasks.update(open, { status: "done" }); }); // leave nothing for the scheduler groups below
  git(proj, "worktree", "remove", "--force", elsewhere);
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

// ---------------------------------------------------------------- 6. worker changes committed on the task branch ----
{
  const setSettings = (f: (s: { paused: boolean; worktrees: boolean }) => void) => write("test", "system", st => { const s = st.settings.get(); f(s); st.settings.set(s); });
  const runWorker = async (title: string) => {
    const t = await write("test", "system", st => {
      const now = new Date().toISOString();
      return st.tasks.insert({ title, description: "", status: "todo", project: "p", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] });
    });
    await setSettings(s => { s.paused = false; });
    await waitFor(title + " → review", async () => (await read(st => st.tasks.get(t.id)))!.status === "review", 30_000);
    await setSettings(s => { s.paused = true; });
    const run = (await read(st => st.runs.list({ kind: "worker" }).filter(r => r.taskId === t.id)))[0]!;
    return { task: (await read(st => st.tasks.get(t.id)))!, run };
  };

  // in a worktree: the worker's uncommitted file is committed on its branch with the repository's own identity
  behaviour = { code: 0, out: "done", writeFile: "w6.txt" };
  await setSettings(s => { s.worktrees = true; });
  const a = await runWorker("auto commit");
  assert.ok(a.run.branch?.startsWith("collab/"), "worker ran in a worktree");
  assert.equal(git(a.run.workdir, "status", "--porcelain"), "", "nothing left uncommitted");
  assert.equal(git(proj, "log", "-1", "--format=%s", a.run.branch!), `#${a.task.id}: auto commit`);
  assert.equal(git(proj, "log", "-1", "--format=%an <%ae>", a.run.branch!), "t <t@example.invalid>", "configured identity kept");
  assert.match(git(proj, "show", "--stat", "--format=", a.run.branch!), /w6\.txt/);
  assert.match(a.task.log.at(-1)!.note, /commit edildi/);
  // merged → the merge check accepts it without an "uncommitted" note
  git(proj, "merge", "-q", "--no-ff", "-m", "m6", a.run.branch!);
  await write("test", "system", st => { st.tasks.update(a.task.id, { status: "done" }); });
  await sweepWorktrees(() => false);
  assert.equal(existsSync(a.run.workdir), false, "verified worktree removed");
  assert.equal((await read(st => st.tasks.get(a.task.id)))!.log.some(e => e.note.startsWith("Birleştirme denetimi")), false);

  // a run that changes nothing makes no commit
  behaviour = { code: 0, out: "done" };
  const b = await runWorker("no changes");
  assert.equal(git(proj, "rev-parse", b.run.branch!), b.run.baseCommit, "no empty commit");
  assert.doesNotMatch(b.task.log.at(-1)!.note, /commit edil/);

  // without a worktree the project's own checkout is never committed to
  behaviour = { code: 0, out: "done", writeFile: "direct.txt" };
  await setSettings(s => { s.worktrees = false; });
  const head = git(proj, "rev-parse", "HEAD");
  const c = await runWorker("no worktree");
  assert.equal(c.run.branch, undefined);
  assert.equal(git(proj, "rev-parse", "HEAD"), head);
  assert.match(git(proj, "status", "--porcelain"), /direct\.txt/);
  git(proj, "clean", "-qfx", "--", "direct.txt");

  // no identity configured anywhere → a neutral one is used for the commit only
  const bare = path.join(dir, "noident");
  mkdirSync(bare, { recursive: true });
  const emptyCfg = path.join(dir, "empty.gitconfig");
  writeFileSync(emptyCfg, "");
  const saved = { g: process.env.GIT_CONFIG_GLOBAL, n: process.env.GIT_CONFIG_NOSYSTEM };
  process.env.GIT_CONFIG_GLOBAL = emptyCfg; process.env.GIT_CONFIG_NOSYSTEM = "1";
  try {
    git(bare, "init", "-q", "-b", "main");
    git(bare, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "--allow-empty", "-m", "base");
    assert.equal(await commitWorkerChanges(bare, "#1: t"), null, "clean tree: nothing to commit");
    writeFileSync(path.join(bare, "f.txt"), "x");
    const r = await commitWorkerChanges(bare, "#1: t");
    assert.ok(r && "sha" in r, "committed: " + JSON.stringify(r));
    assert.equal(git(bare, "log", "-1", "--format=%an <%ae>|%cn"), "AgentCommander <agentcommander@localhost>|AgentCommander");
    assert.equal(gitOk(bare, "config", "user.name"), false, "repository config untouched");
  } finally {
    if (saved.g === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = saved.g;
    if (saved.n === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = saved.n;
  }
  groups++;
}

// ---------------------------------------------------------------- 7. automatic checks (gate) ----
{
  const setPaused = (paused: boolean) => write("test", "system", st => { const s = st.settings.get(); s.paused = paused; s.worktrees = true; st.settings.set(s); });
  const setGate = (gate?: { enabled: boolean; commands: string[] }) => write("test", "system", st => { const p = st.projects.get("p")!; if (gate) p.gate = gate; else delete p.gate; st.projects.put("p", p); });
  const add = (title: string) => write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title, description: "", status: "todo", project: "p", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  });
  const task = async (id: number) => (await read(st => st.tasks.get(id)))!;
  const runs = (id: number) => read(st => st.runs.list({ kind: "worker", taskId: id }));
  // passes only when both files exist, i.e. when the second attempt continued from the first one's work; always leaves a report behind
  writeFileSync(path.join(proj, "check7.cjs"), `const fs = require("node:fs"); fs.writeFileSync("report7.txt", "r"); const miss = ["w7.txt", "fix7.txt"].filter(f => !fs.existsSync(f)); if (miss.length) { console.log("MISSING " + miss.join(" ")); process.exit(1); }`);
  writeFileSync(path.join(proj, "hang7.cjs"), "setInterval(() => {}, 1000)");
  git(proj, "add", "-A"); git(proj, "commit", "-q", "-m", "checks");

  // off (the default, and switched off with commands kept): straight to review, nothing recorded
  await setGate({ enabled: false, commands: ["node check7.cjs"] });
  behaviour = { code: 0, out: "done" };
  const off = await add("gate off");
  await setPaused(false);
  await waitFor("gate off → review", async () => (await task(off)).status === "review", 30_000);
  assert.equal((await runs(off))[0]!.gate, undefined);

  // failed checks → retried from that attempt's branch with the output in the prompt → passes
  await setGate({ enabled: true, commands: ["node check7.cjs"] });
  behaviour = { code: 0, out: "done", writeFile: "w7.txt" };
  const a = await add("gate retry");
  await waitFor("first check fails", async () => (await runs(a))[0]?.gate?.status === "failed", 30_000);
  behaviour = { code: 0, out: "done", writeFile: "fix7.txt" };
  await waitFor("retry → review", async () => (await task(a)).status === "review", 30_000);
  await setPaused(true);
  const all = await runs(a);
  const [r1, r2] = [all[0]!, all.at(-1)!];
  assert.equal(r1.status, "error", "a failed check counts as a failed attempt");
  assert.match(r1.gate!.output!, /MISSING fix7\.txt/);
  assert.match(r1.output, /\$ node check7\.cjs/, "check output is part of the run output");
  assert.equal(r2.status, "ok");
  assert.equal(r2.gate!.status, "passed");
  assert.equal(r2.baseCommit, r1.baseCommit, "changes are still measured from the original base");
  assert.match(git(proj, "ls-tree", "--name-only", r2.branch!), /fix7\.txt[\s\S]*w7\.txt/, "both attempts' work on the new branch");
  assert.match(prompts.at(-1)!, /failed the project's automatic checks[\s\S]*do not start over[\s\S]*MISSING fix7\.txt/);
  assert.equal(git(r2.workdir, "status", "--porcelain"), "", "what the checks left behind is dropped");
  const log = (await task(a)).log.map(e => e.note).join("\n");
  assert.match(log, /Otomatik kontrol geçmedi: `node check7\.cjs`[\s\S]*Deneme 1\/3/);
  assert.match(log, /Otomatik kontrol geçti/);

  // stopping during a check ends the command and does not count as an attempt
  await setGate({ enabled: true, commands: ["node hang7.cjs"] });
  behaviour = { code: 0, out: "done" };
  const s = await add("gate stop");
  await setPaused(false);
  await waitFor("check running", async () => (await runs(s))[0]?.gate?.status === "running", 30_000);
  await setPaused(true);
  assert.equal(disp.stopRun((await runs(s))[0]!.id), true);
  await waitFor("stopped → todo", async () => (await task(s)).status === "todo", 15_000);
  assert.equal(await read(st => st.runs.attempts(s, 0)), 0);
  await write("test", "system", st => { st.tasks.delete(s); });
  await setGate();
  groups++;
}

// ---------------------------------------------------------------- 8. engine not installed ----
{
  const gone = {
    ...fake, id: "gone", label: "Gone", status: async () => ({ state: "missing" as const }),
    run: () => ({ child: spawn(path.join(dir, "no-such-engine"), [], { stdio: ["ignore", "pipe", "pipe"] }), read: () => "", result: async () => null })
  };
  setEnginesForTest([fake as never, gone as never]);
  const setLevel = (fallback: { engine: string; model: string } | null) => write("test", "system", st => {
    const s = st.settings.get(); s.paused = false; s.team["1"] = { engine: "gone", model: "m" }; s.fallback = { ...s.fallback, "1": fallback }; st.settings.set(s);
  });
  const add = (title: string) => write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title, description: "", status: "todo", level: 1, assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  });
  const task = async (id: number) => (await read(st => st.tasks.get(id)))!;
  behaviour = { code: 0, out: "done" };

  await setLevel(null);
  const none = await add("no fallback");
  await waitFor("no fallback → blocked", async () => (await task(none)).status === "blocked", 30_000);
  assert.match((await task(none)).log.at(-1)!.note, /Gone kurulu değil/);

  await setLevel({ engine: "fake", model: "m" });
  const fb = await add("with fallback");
  await waitFor("fallback → review", async () => (await task(fb)).status === "review", 30_000);
  assert.equal((await read(st => st.runs.list({ kind: "worker", taskId: fb }))).at(-1)!.engine, "fake");
  assert.equal(await read(st => st.runs.attempts(fb, 0)), 1, "only the fallback's run counts");
  groups++;
}

// ---------------------------------------------------------------- 9. sent back from review, final approval by the user ----
{
  setEnginesForTest([fake as never]);
  const set = (patch: Record<string, unknown>) => write("test", "system", st => { st.settings.set({ ...st.settings.get(), ...patch }); });
  const task = async (id: number) => (await read(st => st.tasks.get(id)))!;
  const runs = (id: number) => read(st => st.runs.list({ kind: "worker", taskId: id }));
  await set({ paused: true, worktrees: true, autoReview: false });
  behaviour = { code: 0, out: "done", writeFile: "w9.txt" };
  const id = await write("test", "system", st => {
    const now = new Date().toISOString();
    return st.tasks.insert({ title: "rework", description: "", status: "todo", project: "p", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  });
  await set({ paused: false });
  await waitFor("first version in review", async () => (await task(id)).status === "review", 30_000);
  const r1 = (await runs(id))[0]!;
  writeFileSync(path.join(r1.workdir, "left9.txt"), "left behind\n"); // e.g. the reviewer touched the folder: it is carried over too

  behaviour = { code: 0, out: "done", writeFile: "fix9.txt" };
  await write("test", "system", st => { st.tasks.update(id, { status: "todo", rework: { runId: r1.id, by: "you", note: "Rename it", comments: [{ file: "w9.txt", line: 1, side: "new", code: "work", text: "say more" }] } }); });
  await waitFor("second version in review", async () => (await runs(id)).length === 2 && (await task(id)).status === "review", 30_000);
  await set({ paused: true });
  const r2 = (await runs(id)).at(-1)!;
  assert.match(git(proj, "ls-tree", "--name-only", r2.branch!), /fix9\.txt[\s\S]*left9\.txt[\s\S]*w9\.txt/, "continues from the reviewed work");
  assert.equal(r2.baseCommit, r1.baseCommit);
  assert.match(prompts.at(-1)!, /do not start over[\s\S]*Rename it[\s\S]*w9\.txt:1 `work`\s+say more/);
  assert.equal((await task(id)).rework, undefined, "the request is done once the task is back in review");

  // final approval by the user: a task the manager recommended is not reviewed again, new work is
  await write("test", "system", st => {
    st.projects.put("p", { ...st.projects.get("p")!, finalApproval: true });
    for (const x of st.tasks.list()) if (x.id !== id && x.status !== "done") st.tasks.delete(x.id);
    st.tasks.update(id, { opinion: { runId: r2.id, by: "manager", at: new Date().toISOString(), note: "good" } });
  });
  const reviews = () => spawned.filter(k => k === "manager").length;
  const before = reviews();
  await set({ autoReview: true, paused: false });
  await sleep(4_000); // more than one dispatcher tick
  assert.equal(reviews(), before, "already recommended: it waits for the user");
  await write("test", "system", st => { st.tasks.update(id, { opinion: { runId: r1.id, by: "manager", at: new Date().toISOString(), note: "old" } }); });
  await waitFor("review of newer work", () => reviews() > before, 15_000);
  await set({ paused: true, autoReview: false });
  assert.match(prompts.at(-1)!, /the USER gives the final approval[\s\S]*Do NOT merge the branch/);
  assert.doesNotMatch(prompts.at(-1)!, /git merge --no-ff <branch>/);
  groups++;
}

// ---------------------------------------------------------------- 10. live progress of a real Claude adapter run ----
{
  const { COUNT_EVERY_MS, runProgress } = await import("../src/dispatch/progress.js");
  // stands in for the claude CLI: edits a file, reports it as an event, waits for the test, then finishes
  const go = path.join(dir, "go10"), cli = path.join(dir, "claude10.cjs");
  writeFileSync(cli, `
    const fs = require("node:fs"), path = require("node:path");
    const ev = o => process.stdout.write(JSON.stringify(o) + "\\n");
    ev({ type: "system", subtype: "init" });
    fs.writeFileSync("live10.txt", "one\\ntwo");
    ev({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: path.join(process.cwd(), "live10.txt"), content: "quota 429" } }] } });
    const t = setInterval(() => {
      if (!fs.existsSync(${JSON.stringify(go)})) return;
      clearInterval(t);
      ev({ type: "assistant", message: { content: [{ type: "text", text: "All done" }] } });
      ev({ type: "result", subtype: "success", is_error: false, result: "All done" });
    }, 50);`);
  const claudeLike = { ...claudeEngine, validModel: () => true, models: async () => [{ id: "m", name: "m" }], status: async () => ({ state: "ready" as const }), exe: () => process.execPath, buildArgs: () => ({ args: [cli] }) };
  setEnginesForTest([fake as never, claudeLike as never]);
  const id = await write("test", "system", st => {
    const now = new Date().toISOString();
    const p = st.projects.get("p")!; delete p.finalApproval; p.gate = { enabled: true, commands: ["node -v", "node -v"] }; st.projects.put("p", p);
    for (const x of st.tasks.list()) if (x.status !== "done") st.tasks.delete(x.id);
    st.settings.set({ ...st.settings.get(), paused: false, worktrees: true, autoReview: false });
    return st.tasks.insert({ title: "live", description: "", status: "todo", project: "p", model: "claude:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  });
  const run = async () => (await read(st => st.runs.list({ kind: "worker", taskId: id }))).at(-1);
  await waitFor("the step is in the run record while it works", async () => /→ Write live10\.txt/.test((await run())?.output ?? ""), 30_000);
  const r = (await run())!;
  assert.equal(r.status, "running");
  assert.equal(runProgress(false)[r.id]!.phase, "run");
  assert.equal(runProgress(false)[r.id]!.files, undefined, "nothing is counted unless the panel asks");
  runProgress(true);
  await waitFor("files counted", () => !!runProgress(false)[r.id]?.files, 15_000);
  const seen = runProgress(false)[r.id]!;
  assert.deepEqual(seen.files, { count: 1, add: 2, del: 0 });
  assert.ok(Date.now() - seen.activeAt < 60_000);
  assert.ok(COUNT_EVERY_MS >= 5_000);
  writeFileSync(go, "");
  await waitFor("live run in review", async () => { const x = await read(st => st.tasks.get(id)); return x!.status === "review"; }, 30_000);
  const done = (await run())!;
  assert.match(done.output, /→ Write live10\.txt\nAll done/);
  assert.equal(done.gate?.status, "passed");
  assert.equal(done.gate?.at, undefined);
  const note = (await read(st => st.tasks.get(id)))!.log.at(-1)!.note;
  assert.match(note, /All done/);
  assert.doesNotMatch(note, /→ Write/, "the summary is the final message, not the steps");
  assert.deepEqual(runProgress(true), {}, "an ended run leaves nothing behind");
  groups++;
}

// ---------------------------------------------------------------- 11. tokens, cost and daily budgets ----
{
  setEnginesForTest([fake as never]);
  behaviour = { code: 0, out: "done", usage: { tokens: 700, costUsd: 0.6 } };
  const now = new Date().toISOString();
  const add = (st: Store, title: string, project?: string) =>
    st.tasks.insert({ title, description: "", status: "todo", ...(project ? { project } : {}), model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id;
  const [first, second, other] = await write("test", "system", st => {
    const p = st.projects.get("p")!; delete p.gate; p.budget = { usd: 1 }; st.projects.put("p", p);
    for (const x of st.tasks.list()) if (x.status !== "done") st.tasks.delete(x.id);
    const ids = [add(st, "first", "p"), add(st, "second", "p"), add(st, "other")];
    st.settings.set({ ...st.settings.get(), paused: false, worktrees: false, autoReview: false, parallel: 1 });
    return ids;
  }) as [number, number, number];
  const status = async (id: number) => (await read(st => st.tasks.get(id)))!.status;
  await waitFor("the budget lets the first two run", async () => (await status(first)) === "review" && (await status(second)) === "review", 30_000);
  await waitFor("work outside the project goes on", async () => (await status(other)) === "review", 30_000);
  const run = (await read(st => st.runs.list({ kind: "worker", taskId: first }))).at(-1)!;
  assert.deepEqual(run.usage, { tokens: 700, costUsd: 0.6 });
  const spawnsBefore = spawned.length;
  const [held, free] = await write("test", "system", st => {
    const s = st.settings.get(); s.autoReview = true; st.settings.set(s); // reviews of the project are held back too
    st.tasks.update(other, { status: "done" });
    return [add(st, "held", "p"), add(st, "free")];
  }) as [number, number];
  await waitFor("a task outside the project still runs", async () => (await status(free)) !== "todo", 30_000);
  await write("test", "system", st => { st.tasks.delete(free); });
  await sleep(3500); // one more tick: `held` was already passed over when `free` was picked, the review gets its chance now
  assert.equal(await status(held), "todo", "the used-up budget holds the task back");
  assert.equal(await status(first), "review", "and the automatic review");
  assert.ok(spawned.slice(spawnsBefore).filter(k => k === "worker").length === 1, "only the free task ran");
  const notices = (await read(st => st.snapshot())).messages.filter(m => m.from === "dispatcher" && /günlük bütçesi doldu/.test(m.text));
  assert.equal(notices.length, 1, "announced once");
  assert.match(notices[0]!.text, /1\.20 \$ \/ 1\.00 \$/);
  behaviour = { code: 0, out: "done" };
  await write("test", "system", st => { const p = st.projects.get("p")!; p.budget = { usd: 100 }; st.projects.put("p", p); const s = st.settings.get(); s.autoReview = false; st.settings.set(s); });
  await waitFor("a raised budget releases the task", async () => (await status(held)) === "review", 30_000);
  assert.equal("usage" in (await read(st => st.runs.list({ kind: "worker", taskId: held }))).at(-1)!, false, "nothing reported, nothing stored");
  groups++;
}

// ---------------------------------------------------------------- 12. archived and removed projects hold their work ----
{
  behaviour = { code: 0, out: "done" };
  const now = new Date().toISOString();
  const add = (st: Store, title: string, o: { project?: string; team?: string; dependsOn?: number[]; status?: "todo" | "review" | "blocked" } = {}) =>
    st.tasks.insert({ title, description: "", status: "todo", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [], ...o }).id;
  const status = async (id: number) => (await read(st => st.tasks.get(id)))!.status;
  const spawnsBefore = spawned.length; // before the tasks are added
  const [archived, removed, dependent, inReview, free, blocked] = await write("test", "system", st => {
    for (const x of st.tasks.list()) st.tasks.delete(x.id);
    const p = st.projects.get("p")!; delete p.budget; p.archivedAt = now; st.projects.put("p", p);
    st.teams.put("api12", { name: "api12", skills: [], startAfter: [], talksTo: [], createdAt: "" });
    st.teams.put("web12", { name: "web12", skills: [], startAfter: ["api12"], talksTo: [], createdAt: "" });
    st.settings.set({ ...st.settings.get(), paused: false, worktrees: false, autoReview: false, parallel: 1 });
    const first = add(st, "archived", { project: "p", team: "api12" });
    return [first, add(st, "removed", { project: "yok" }), add(st, "dependent", { dependsOn: [first] }), add(st, "inReview", { project: "p", status: "review" }), add(st, "free", { team: "web12" }), add(st, "blocked", { project: "p", status: "blocked" })];
  }) as [number, number, number, number, number, number];
  await waitFor("a team is not held up by an archived project", async () => (await status(free)) !== "todo", 30_000);
  await write("test", "system", st => { st.tasks.delete(free); const s = st.settings.get(); s.autoReview = true; st.settings.set(s); });
  await sleep(3500);
  assert.equal(await status(archived), "todo", "archived project: nothing starts");
  assert.equal(await status(removed), "todo", "removed project: nothing starts");
  assert.equal(await status(dependent), "todo", "a task in the archive still counts as unfinished");
  assert.equal(await status(inReview), "review");
  assert.equal(await status(blocked), "blocked");
  assert.deepEqual(spawned.slice(spawnsBefore), ["worker"], "only `free` ran: no automatic review, no triage");
  // the held tasks are older, yet they must not take the turn of the others
  const [openBlocked, openReview] = await write("test", "system", st => [add(st, "openBlocked", { status: "blocked" }), add(st, "openReview", { status: "review" })]) as [number, number];
  const runFor = (kind: "triage" | "review", taskId: number) => async () => (await read(st => st.runs.list({ kind }))).some(r => r.taskId === taskId);
  await waitFor("triage of a task that is not held", runFor("triage", openBlocked));
  await waitFor("review of a task that is not held", runFor("review", openReview));
  await write("test", "system", st => { st.tasks.delete(openBlocked); st.tasks.delete(openReview); });
  await write("test", "system", st => { const p = st.projects.get("p")!; delete p.archivedAt; st.projects.put("p", p); const s = st.settings.get(); s.autoReview = false; st.settings.set(s); });
  await waitFor("a restored project goes on", async () => (await status(archived)) === "review", 30_000);
  groups++;
}

// ---------------------------------------------------------------- 13. a project archived while its run is about to start ----
{
  behaviour = { code: 0, out: "done" };
  const now = new Date().toISOString();
  const setArchived = (on: boolean) => write("test", "system", st => {
    const p = st.projects.get("p")!; if (on) p.archivedAt = now; else delete p.archivedAt; st.projects.put("p", p);
  });
  await write("test", "system", st => {
    for (const x of st.tasks.list()) st.tasks.delete(x.id);
    st.agents.put("you", { lastSeen: now, role: "human" });
    st.settings.set({ ...st.settings.get(), paused: false, worktrees: false, autoReview: true });
  });
  /** Archives "p" at the moment `starter` has picked its work but not yet inserted the run: between the two it looks for the folder. */
  const archiveDuring = (starter: string) => {
    const real = fsp.access;
    const hook = { fired: false, restore: () => { fsp.access = real; } };
    fsp.access = async (...a: Parameters<typeof real>) => {
      if (!hook.fired && a[0] === proj && new Error().stack!.includes(starter)) { hook.fired = true; await setArchived(true); }
      return real(...a);
    };
    return hook;
  };
  const addTask = (status: "review" | "blocked") => write("test", "system", st =>
    st.tasks.insert({ title: "race " + status, description: "", status, project: "p", model: "fake:m", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] }).id);
  for (const { kind, starter, add } of [
    { kind: "chat", starter: "maybeStartChatWithSlot", add: () => write("test", "system", st => { addMessage(st, { from: "you", to: "manager", project: "p", text: "race" }); return 0; }) },
    { kind: "review", starter: "maybeStartReviewWithSlot", add: () => addTask("review") },
    { kind: "triage", starter: "maybeStartTriageWithSlot", add: () => addTask("blocked") }
  ] as const) {
    const count = () => read(st => st.runs.list({ kind }).filter(r => r.project === "p").length);
    const before = await count();
    const hook = archiveDuring(starter);
    let id = 0;
    try {
      id = await add();
      await waitFor(kind + " picks its work", () => hook.fired);
      await waitFor(kind + " gives the manager's slot back", () => !disp.managerActive());
    } finally { hook.restore(); }
    assert.equal(await count(), before, kind + ": nothing starts in a project archived meanwhile");
    // the same work starts once the project is restored, so the check above really was about the archive
    await setArchived(false);
    await waitFor(kind + " starts after the restore", async () => (await count()) > before);
    await waitFor(kind + " run to finish", () => !disp.managerActive());
    if (id) await write("test", "system", st => { st.tasks.delete(id); });
  }
  groups++;
}

setEnginesForTest(null);
console.log(`dispatcher-test: ${groups} groups passed`);
process.exit(0);
