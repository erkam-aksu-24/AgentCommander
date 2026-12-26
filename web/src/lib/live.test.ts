import { describe, expect, test } from "vitest";
import type { ApiState } from "../api/types";
import {
  changesSig, changesSummary, checkUrl, isOwnOrigin, diffRows, fileTag, nextFile, pickSource, previewNote, urlPlaceholder, watchSources,
  type Source,
} from "./live";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false, live: {},
    ...partial,
  } as unknown as ApiState;
}

const tasks = [{ id: 1, title: "x".repeat(60) }, { id: 2, title: "Menü" }];

describe("watchSources", () => {
  test("offers no archived project", () => {
    const run = (id: number, project: string) => ({ id, taskId: 1, kind: "worker", status: "ok", branch: "x", project });
    const s = stateWith({ projects: { a: {}, b: { archivedAt: "2026-01-01T00:00:00Z" } }, runs: [run(1, "a"), run(2, "b"), run(3, "gone")] });
    expect(watchSources(s).map(x => x.id)).toEqual(["proj:a", "run:3", "run:1"]);
  });

  test("lists running workers, projects, then recent runs newest first", () => {
    const s = stateWith({
      tasks,
      running: [10],
      projects: { site: {} },
      runs: [
        { id: 10, taskId: 1, kind: "worker", status: "running", agent: "agy-3" },
        { id: 11, taskId: 2, kind: "worker", status: "running" },
        { id: 12, taskId: 2, kind: "worker", status: "ok", baseCommit: "abc", agent: "claude-4" },
        { id: 13, taskId: 2, kind: "plan", status: "ok", baseCommit: "abc" },
        { id: 14, taskId: 9, kind: "worker", status: "error", branch: "b" },
      ],
    });
    expect(watchSources(s)).toEqual([
      { id: "run:10", label: "● Çalışıyor: #1 " + "x".repeat(46) + " (agy-3)", running: true },
      { id: "proj:site", label: "Proje: site (çalışma dizini)" },
      { id: "run:14", label: "Son: #9  · çalışma 14" },
      { id: "run:12", label: "Son: #2 Menü · çalışma 12" },
    ]);
  });

  test("keeps only the last 12 finished runs", () => {
    const runs = Array.from({ length: 15 }, (_, i) => ({ id: 100 + i, taskId: 2, kind: "worker", status: "ok", baseCommit: "abc" }));
    const ids = watchSources(stateWith({ tasks, runs })).map(x => x.id);
    expect(ids).toEqual(Array.from({ length: 12 }, (_, i) => "run:" + (114 - i)));
  });
});

test("pickSource", () => {
  const srcs: Source[] = [{ id: "proj:a", label: "Proje: a (çalışma dizini)" }, { id: "run:5", label: "● Çalışıyor: #1 t (x)", running: true }, { id: "run:4", label: "Son: #1 t · çalışma 4" }];
  expect(pickSource(srcs, "run:4")).toBe("run:4");
  expect(pickSource(srcs, "run:99")).toBe("run:5");
  expect(pickSource(srcs.filter(x => x.id !== "run:5"), "")).toBe("proj:a");
  expect(pickSource([], "run:5")).toBe("");
});

test("pickSource prefers the running source by data, whatever its label says", () => {
  const srcs: Source[] = [{ id: "run:4", label: "● looks running" }, { id: "proj:a", label: "a" }, { id: "run:5", label: "Running: #1 t (x)", running: true }];
  expect(pickSource(srcs, "")).toBe("run:5");
  expect(pickSource(srcs.map(x => ({ id: x.id, label: x.label })), "")).toBe("run:4"); // no running source: first one
});

test("diffRows classifies lines and marks truncation", () => {
  expect(diffRows("diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n same\n", false)).toEqual([
    { cls: "meta", text: "diff --git a/x b/x" }, { cls: "meta", text: "index 1..2" }, { cls: "meta", text: "--- a/x" },
    { cls: "meta", text: "+++ b/x" }, { cls: "hunk", text: "@@ -1 +1 @@" }, { cls: "del", text: "-old" },
    { cls: "add", text: "+new" }, { cls: "ctx", text: " same" }, { cls: "ctx", text: " " },
  ]);
  expect(diffRows("a", true).at(-1)).toEqual({ cls: "meta", text: "… diff kısaltıldı" });
  const long = diffRows(Array.from({ length: 1600 }, (_, i) => "+" + i).join("\n"), false);
  expect(long).toHaveLength(1501);
  expect(long[1500]).toEqual({ cls: "meta", text: "… diff kısaltıldı" });
});

test("changesSummary, fileTag, changesSig, nextFile", () => {
  const f = [{ path: "a.ts", status: "M", add: 3, del: 1, mtime: 5 }, { path: "b.ts", status: "?", add: 7, del: 0, mtime: 6 }];
  expect(changesSummary(f, true)).toBe("2 dosya · +10 −1 · canlı");
  expect(changesSummary([], false)).toBe("0 dosya · +0 −0");
  expect(fileTag("?")).toEqual({ cls: "q", tag: "U" });
  expect(fileTag("D")).toEqual({ cls: "D", tag: "D" });
  expect(changesSig(f)).not.toBe(changesSig([{ ...f[0], mtime: 9 }, f[1]]));
  expect(nextFile(f, "b.ts")).toBe("b.ts");
  expect(nextFile(f, "gone.ts")).toBe("a.ts");
  expect(nextFile([], "a.ts")).toBe("");
});

test("url helpers", () => {
  expect(checkUrl("localhost:5173")).toBe("Adres http:// veya https:// ile başlamalı");
  expect(checkUrl("HTTP://localhost:5173")).toBe("");
  expect(urlPlaceholder("")).toBe("veya bir adres: http://localhost:5173");
  expect(urlPlaceholder("http://localhost:5000")).toBe("önerilen: http://localhost:5000 (uygulama çalışırken)");
  expect(previewNote(false, "http://localhost:5000")).toBe("Statik sayfa yok. Uygulamayı çalıştırıp şu adresi yazın: http://localhost:5000");
  expect(previewNote(true, "http://localhost:5000")).toBe("");
  expect(previewNote(false, "")).toBe("");
});

test("previews of the dashboard's own origin are rejected", () => {
  const own = "http://127.0.0.1:4777";
  expect(isOwnOrigin("http://127.0.0.1:4777/x", own)).toBe(true);
  expect(isOwnOrigin("http://localhost:4777", own)).toBe(true);
  expect(isOwnOrigin("http://localhost:5173", own)).toBe(false);
  expect(isOwnOrigin("http://127.0.0.1:4778", own)).toBe(false);
  expect(isOwnOrigin("http://example.com", own)).toBe(false);
  expect(isOwnOrigin("not a url", "")).toBe(false);
  expect(checkUrl("http://localhost:4777/api/state", own)).not.toBe("");
  expect(checkUrl("http://localhost:5173", own)).toBe("");
});
