import { beforeEach, describe, expect, it } from "vitest";
import type { ApiState, Task } from "../api/types";
import { emptyDraft, loadDraft, parseDiff, putComment, requestBody, rowAnchor, storeDraft, taskOpinion } from "./review";

const DIFF = [
  "diff --git a/a.sql b/a.sql", "index 1..2 100644", "--- a/a.sql", "+++ b/a.sql",
  "@@ -3,3 +3,4 @@ function x", " keep", "--- old comment", "+++ new", "+two", " end",
  "@@ -20 +21 @@", "-x", "+y", "\\ No newline at end of file", "",
].join("\n");

describe("parseDiff", () => {
  it("numbers the lines of every hunk and keeps lines that look like headers", () => {
    const { rows, cut } = parseDiff(DIFF);
    expect(cut).toBe(false);
    expect(rows).toEqual([
      { cls: "hunk", text: "@@ -3,3 +3,4 @@ function x" },
      { cls: "ctx", text: "keep", old: 3, new: 3 },
      { cls: "del", text: "-- old comment", old: 4 },
      { cls: "add", text: "++ new", new: 4 },
      { cls: "add", text: "two", new: 5 },
      { cls: "ctx", text: "end", old: 5, new: 6 },
      { cls: "hunk", text: "@@ -20 +21 @@" },
      { cls: "del", text: "x", old: 20 },
      { cls: "add", text: "y", new: 21 },
      { cls: "meta", text: "\\ No newline at end of file" },
    ]);
    expect(rows.map(rowAnchor)[2]).toEqual({ side: "old", line: 4 });
    expect(rows.map(rowAnchor)[1]).toEqual({ side: "new", line: 3 });
    expect(rowAnchor(rows[0]!)).toBeNull();
  });
  it("keeps notes about files without text and cuts a very long diff", () => {
    expect(parseDiff("diff --git a/x b/x\nBinary files a/x and b/x differ").rows).toEqual([{ cls: "meta", text: "Binary files a/x and b/x differ" }]);
    expect(parseDiff("@@ -0,0 +1,5000 @@\n" + "+a\n".repeat(5000)).cut).toBe(true);
  });
});

describe("comments", () => {
  const c = (file: string, line: number, text: string, side: "new" | "old" = "new") => ({ file, line, side, code: "", text });
  it("holds one comment per line, sorted; an empty one is removed", () => {
    let list = putComment([], c("b.ts", 9, "one"));
    list = putComment(list, c("a.ts", 12, " two "));
    list = putComment(list, c("a.ts", 12, "removed line", "old"));
    list = putComment(list, c("a.ts", 2, "three"));
    expect(list.map(x => x.file + x.line + x.text)).toEqual(["a.ts2three", "a.ts12two", "a.ts12removed line", "b.ts9one"]);
    expect(putComment(list, c("b.ts", 9, "new"))).toHaveLength(4);
    expect(putComment(list, c("b.ts", 9, "  "))).toHaveLength(3);
  });
  it("sends a comment that is still open in the editor", () => {
    const d = { ...emptyDraft("v"), note: " n ", editing: c("a.ts", 1, "open") };
    expect(requestBody(d)).toEqual({ note: "n", comments: [c("a.ts", 1, "open")] });
    expect(requestBody({ ...d, editing: c("a.ts", 1, " ") }).comments).toEqual([]);
  });
});

describe("draft storage", () => {
  const mem = new Map<string, string>();
  beforeEach(() => {
    mem.clear();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } });
  });
  it("is kept per task and removed when empty or broken", () => {
    storeDraft(1, { ...emptyDraft("v"), note: "x" });
    expect(loadDraft(1)?.note).toBe("x");
    expect(loadDraft(2)).toBeNull();
    storeDraft(1, emptyDraft("v"));
    expect(mem.size).toBe(0);
    mem.set("reviewDraft:3", "{broken");
    expect(loadDraft(3)).toBeNull();
  });
});

describe("taskOpinion", () => {
  const s = { runs: [{ id: 4, taskId: 7, kind: "worker" }, { id: 6, taskId: 7, kind: "worker" }, { id: 9, taskId: 7, kind: "review" }] } as unknown as ApiState;
  const task = (status: string, runId: number) => ({ id: 7, status, opinion: { runId, by: "manager", at: "", note: "ok" } }) as unknown as Task;
  it("counts only for the newest work of a task in review", () => {
    expect(taskOpinion(s, task("review", 6))?.note).toBe("ok");
    expect(taskOpinion(s, task("review", 4))).toBeNull();
    expect(taskOpinion(s, task("todo", 6))).toBeNull();
    expect(taskOpinion(s, { id: 7, status: "review" } as Task)).toBeNull();
  });
});
