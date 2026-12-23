import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Run, Task } from "../../src/store.js";

const dir = mkdtempSync(path.join(os.tmpdir(), "collab-review-"));
process.env.COLLAB_DIR = dir;
const { setStoreRole, write } = await import("../../src/db/tx.js");
const { mergeTask, parseComments, requestLog, reviewDiff, reviewInfo, reworkNote } = await import("../../src/review.js");
const { worktreesRoot } = await import("../../src/worktrees.js");

const repo = path.join(dir, "proj");
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const file = (name: string, cwd = repo) => readFileSync(path.join(cwd, name), "utf8").replace(/\r\n/g, "\n");
const now = "2026-01-01T00:00:00.000Z";
let n = 0;

/** A task in review whose worker run left `files` on its own branch in a worktree. */
async function reviewed(files: Record<string, string>, commit = true): Promise<{ id: number; wt: string; branch: string }> {
  const name = `w${++n}`, branch = `collab/${name}`, wt = path.join(worktreesRoot(), name);
  mkdirSync(worktreesRoot(), { recursive: true });
  const baseCommit = git(repo, "rev-parse", "HEAD");
  git(repo, "worktree", "add", "-q", "-b", branch, wt);
  for (const [f, text] of Object.entries(files)) writeFileSync(path.join(wt, f), text);
  if (commit) { git(wt, "add", "-A"); git(wt, "commit", "-q", "-m", name); }
  const id = await write("t", "system", st => {
    const task = st.tasks.insert({ title: name, description: "", status: "review", project: "p", assignee: null, createdBy: "t", createdAt: now, updatedAt: now, log: [] } as Omit<Task, "id">);
    st.runs.insert({ taskId: task.id, agent: "w", model: "m", kind: "worker", project: "p", startedAt: now, status: "ok", workdir: wt, branch, baseCommit, output: "" } as Omit<Run, "id">);
    return task.id;
  });
  return { id, wt, branch };
}

beforeAll(async () => {
  setStoreRole("dashboard");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@example.invalid"); git(repo, "config", "user.name", "t"); git(repo, "config", "core.autocrlf", "false");
  writeFileSync(path.join(repo, "a.txt"), "one\ntwo\nthree\n");
  git(repo, "add", "-A"); git(repo, "commit", "-q", "-m", "base");
  await write("t", "system", st => { st.projects.put("p", { name: "p", path: repo, git: true }); });
});

describe("reviewing a branch", () => {
  it("shows the branch's own changes and merges exactly the reviewed commit", async () => {
    const x = await reviewed({ "new.txt": "hello\n" });
    writeFileSync(path.join(repo, "main.txt"), "m\n"); git(repo, "add", "-A"); git(repo, "commit", "-q", "-m", "main moved on");
    const info = (await reviewInfo(x.id))!;
    expect(info).toMatchObject({ mode: "branch", branch: x.branch, target: "main", merged: false });
    expect(info.files.map(f => f.path)).toEqual(["new.txt"]);
    expect(info.conflicts).toBeUndefined();
    const d = await reviewDiff(x.id, "new.txt", info.head!);
    expect("diff" in d && d.diff).toContain("+hello");
    expect(await reviewDiff(x.id, "main.txt", info.head!)).toHaveProperty("error");

    // the branch moved after the user looked: nothing is merged
    writeFileSync(path.join(x.wt, "late.txt"), "l\n"); git(x.wt, "add", "-A"); git(x.wt, "commit", "-q", "-m", "late");
    const before = git(repo, "rev-parse", "HEAD");
    expect(await mergeTask(x.id, info.head)).toMatchObject({ ok: false });
    expect(await reviewDiff(x.id, "new.txt", info.head!)).toHaveProperty("error");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);

    expect(await mergeTask(x.id, (await reviewInfo(x.id))!.head)).toEqual({ ok: true, merged: true });
    expect(existsSync(path.join(repo, "new.txt")) && existsSync(path.join(repo, "late.txt"))).toBe(true);
    expect(git(repo, "log", "-1", "--format=%s")).toBe(`Merge #${x.id}: ${x.branch.slice(7)} (${x.branch})`);
    const after = (await reviewInfo(x.id))!;
    expect(after.merged).toBe(true);
    expect(after.files.map(f => f.path)).toContain("new.txt"); // still visible after the merge
    expect(await mergeTask(x.id, after.head)).toEqual({ ok: true, merged: false });
  });

  it("refuses a conflict without touching the project folder", async () => {
    const x = await reviewed({ "a.txt": "one\nBRANCH\nthree\n" });
    writeFileSync(path.join(repo, "a.txt"), "one\nMAIN\nthree\n"); git(repo, "commit", "-qam", "main edit");
    writeFileSync(path.join(repo, "mine.txt"), "uncommitted\n");
    const head = git(repo, "rev-parse", "HEAD");
    const info = (await reviewInfo(x.id))!;
    expect(info.conflicts).toEqual(["a.txt"]);
    const r = await mergeTask(x.id, info.head);
    expect(r.ok === false && r.error).toContain("a.txt");
    expect(git(repo, "rev-parse", "HEAD")).toBe(head);
    expect(file("a.txt")).toBe("one\nMAIN\nthree\n");
    expect(git(repo, "status", "--porcelain")).toBe("?? mine.txt");
  });

  it("refuses to overwrite the user's uncommitted changes, but merges beside unrelated ones", async () => {
    const x = await reviewed({ "main.txt": "from branch\n" });
    writeFileSync(path.join(repo, "main.txt"), "my edit\n");
    const r = await mergeTask(x.id);
    expect(r.ok === false && r.error).toContain("main.txt");
    expect(file("main.txt")).toBe("my edit\n");
    git(repo, "checkout", "-q", "main.txt");
    writeFileSync(path.join(repo, "a.txt"), "unrelated edit\n");
    expect(await mergeTask(x.id)).toEqual({ ok: true, merged: true });
    expect(file("main.txt")).toBe("from branch\n");
    expect(file("a.txt")).toBe("unrelated edit\n");
    git(repo, "checkout", "-q", "a.txt");
  });

  it("puts uncommitted work on the branch first and asks for another look", async () => {
    const x = await reviewed({ "left.txt": "left\n" }, false);
    const info = (await reviewInfo(x.id))!;
    expect(info.uncommitted).toBe(true);
    expect((await mergeTask(x.id, info.head)).ok).toBe(false);
    const next = (await reviewInfo(x.id))!;
    expect(next.uncommitted).toBeUndefined();
    expect(next.files.map(f => f.path)).toEqual(["left.txt"]);
    expect(await mergeTask(x.id, next.head)).toEqual({ ok: true, merged: true });
  });

  it("does not merge into an unfinished merge or a detached HEAD", async () => {
    const x = await reviewed({ "z.txt": "z\n" });
    git(repo, "checkout", "-q", "--detach");
    expect((await mergeTask(x.id)).ok).toBe(false);
    git(repo, "checkout", "-q", "main");
    const head = git(repo, "rev-parse", "HEAD");
    writeFileSync(path.join(repo, ".git", "MERGE_HEAD"), head + "\n");
    expect((await mergeTask(x.id)).ok).toBe(false);
    expect(existsSync(path.join(repo, ".git", "MERGE_HEAD"))).toBe(true); // the user's merge is left alone
    git(repo, "merge", "--quit");
  });

  it("says when there is nothing to show", async () => {
    const x = await reviewed({ "gone.txt": "g\n" });
    git(repo, "worktree", "remove", "--force", x.wt); git(repo, "branch", "-D", x.branch);
    const info = (await reviewInfo(x.id))!;
    expect(info.mode).toBe("none");
    expect(info.note).toContain(x.branch);
    expect(await mergeTask(x.id)).toEqual({ ok: true, merged: false });
    expect(await reviewInfo(99999)).toBeNull();
  });
});

describe("sending back", () => {
  it("checks comments", () => {
    const ok = { file: "a.ts", line: 3, side: "old", code: "x\ny", text: " fix " };
    expect(parseComments([ok])).toEqual([{ file: "a.ts", line: 3, side: "old", code: "x y", text: "fix" }]);
    expect(parseComments(undefined)).toEqual([]);
    for (const bad of [{ ...ok, line: 0 }, { ...ok, line: "3" }, { ...ok, text: " " }, { ...ok, text: "x".repeat(1001) }, { ...ok, file: "a\nb" }, null]) expect(parseComments([bad])).toBeNull();
    expect(parseComments(Array(51).fill(ok))).toBeNull();
    expect(parseComments("x")).toBeNull();
  });
  it("tells the worker what to change and where", () => {
    const comments = [{ file: "a.ts", line: 3, side: "new" as const, code: "let `x`", text: "use const" }, { file: "b.ts", line: 9, side: "old" as const, code: "", text: "bring back" }];
    const text = reworkNote({ runId: 1, by: "you", note: "Rename it", comments }, true);
    expect(text).toContain("do not start over");
    expect(text).toContain("Rename it");
    expect(text).toContain("1. a.ts:3 `let 'x'`\n   use const");
    expect(text).toContain("2. b.ts:9 (a line the work removed)\n   bring back");
    expect(reworkNote({ runId: 1, by: "you" }, false)).toContain("could not be carried over");
    const conflict = { target: "main", files: ["a.ts"] };
    expect(reworkNote({ runId: 1, by: "you", conflict }, true)).toContain("`git merge main`");
    expect(reworkNote({ runId: 1, by: "you", conflict }, false)).not.toContain("git merge");
    expect(requestLog("Rename it", comments)).toMatch(/Rename it\n• a\.ts:3 — use const\n• b\.ts:9 \(.+\) — bring back/);
  });
});
