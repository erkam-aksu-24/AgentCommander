import { describe, expect, it } from "vitest";
import type { ApiState, Run, Task } from "../api/types";
import {
  addDep, addSkill, applyDraftBody, cardMeta, cardState, colClass, dropTarget, isTaskRunning, lastNote, liveWorkerRun, priorityOf,
  taskCode, taskRoute, tasksFor, teamWaitFor, waitingDeps,
} from "./board";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false, live: {},
    ...partial,
  } as unknown as ApiState;
}

const task = (extra: Partial<Task>): Task => ({ id: 1, status: "todo", ...extra }) as Task;

describe("board", () => {
  it("taskCode pads to three digits", () => {
    expect(taskCode(7)).toBe("#TSK-007");
    expect(taskCode(1234)).toBe("#TSK-1234");
  });

  it("priorityOf defaults to medium", () => {
    expect(priorityOf(task({}))).toBe("medium");
    expect(priorityOf(task({ priority: "critical" }))).toBe("critical");
  });

  it("tasksFor ignores a filter for a deleted project", () => {
    const s = stateWith({
      projects: { a: {} },
      tasks: [task({ id: 1, project: "a" }), task({ id: 2, project: "b" }), task({ id: 3 })],
    });
    expect(tasksFor(s, "a").map(t => t.id)).toEqual([1]);
    expect(tasksFor(s, "gone").map(t => t.id)).toEqual([1, 2, 3]);
    expect(tasksFor(s, "").map(t => t.id)).toEqual([1, 2, 3]);
  });

  it("waitingDeps lists unfinished existing deps only", () => {
    const t = task({ id: 5, dependsOn: [1, 2, 9] });
    const s = stateWith({ tasks: [task({ id: 1, status: "done" }), task({ id: 2, status: "todo" }), t] });
    expect(waitingDeps(s, t)).toEqual([2]);
  });

  it("teamWaitFor lists startAfter teams with unfinished tasks", () => {
    const s = stateWith({
      teams: { web: { startAfter: ["api", "db"] } },
      tasks: [task({ id: 1, team: "api", status: "todo" }), task({ id: 2, team: "db", status: "done" })],
    });
    expect(teamWaitFor(s, task({ team: "web" }))).toEqual(["api"]);
    expect(teamWaitFor(s, task({ team: "nope" }))).toEqual([]);
  });

  it("isTaskRunning and liveWorkerRun need the run in s.running", () => {
    const runs = [
      { id: 5, taskId: 1, status: "running", kind: "worker" },
      { id: 6, taskId: 2, status: "running", kind: "review" },
    ] as Run[];
    const s = stateWith({ runs, running: [5, 6] });
    expect(isTaskRunning(s, 1)).toBe(true);
    expect(liveWorkerRun(s, 1)?.id).toBe(5);
    expect(liveWorkerRun(s, 2)).toBeUndefined();
    expect(isTaskRunning({ ...s, running: [] }, 1)).toBe(false);
  });

  it("lastNote uses the last log entry's first line", () => {
    const t = task({ log: [{ by: "a", note: "old", at: "" }, { by: "bob", note: "line1\nline2", at: "" }] });
    expect(lastNote(t)).toEqual({ line: "bob: line1", full: "line1\nline2" });
    expect(lastNote(task({ log: [] }))).toBeNull();
  });

  it("dropTarget ignores foreign drags and same-column drops", () => {
    const ts = [task({ id: 1, status: "todo" })];
    expect(dropTarget(null, ts, "done")).toBeNull();
    expect(dropTarget(1, ts, "todo")).toBeNull();
    expect(dropTarget(99, ts, "done")).toBeNull();
    expect(dropTarget(1, ts, "done")?.id).toBe(1);
  });

  it("addDep parses refs and rejects bad ones", () => {
    const t1 = task({ id: 1, dependsOn: [2] });
    const s = stateWith({ tasks: [t1, task({ id: 2 }), task({ id: 3 })] });
    expect(addDep(s, t1, "#3 Some title")).toEqual({ kind: "add", value: [2, 3] });
    expect(addDep(s, t1, "#2 x")).toEqual({ kind: "none" });
    expect(addDep(s, t1, "#1")).toEqual({ kind: "error", message: "Bir görev kendine bağlı olamaz." });
    expect(addDep(s, t1, "abc")).toEqual({ kind: "error", message: "Görev bulunamadı. Listeden seçin." });
    expect(addDep(s, t1, "#77")).toEqual({ kind: "error", message: "Görev bulunamadı. Listeden seçin." });
  });

  it("addSkill checks name, duplicates and the 12 limit", () => {
    const t = task({ skills: ["tdd"] });
    const t12 = task({ skills: Array.from({ length: 12 }, (_, i) => "s" + i) });
    const s = stateWith({ skills: { figma: {}, tdd: {} } });
    expect(addSkill(s, t, "  figma ")).toEqual({ kind: "add", value: ["tdd", "figma"] });
    expect(addSkill(s, t, "")).toEqual({ kind: "none" });
    expect(addSkill(s, t, "tdd")).toEqual({ kind: "none" });
    expect(addSkill(s, t, "nope")).toEqual({ kind: "error", message: "Bilinmeyen beceri: nope. Listeden seçin." });
    expect(addSkill(s, t12, "figma")).toEqual({ kind: "error", message: "Bir göreve en fazla 12 beceri atanır. Çok sayıda beceri için takım becerilerini kullanın." });
  });

  it("applyDraftBody restarts the task with the changed fields only", () => {
    const note = "Seviye/model değiştirildi; çalışma durduruldu, yeni ayarla yeniden başlatılıyor.";
    expect(applyDraftBody({ id: 1, level: "4" })).toEqual({ status: "todo", note, level: "4" });
    expect(applyDraftBody({ id: 1, level: "", model: "claude:opus" })).toEqual({ status: "todo", note, level: "", model: "claude:opus" });
  });

  it("taskRoute prefers the task's own model over its level slot", () => {
    const s = stateWith({ settings: { manager: { model: "opus" }, team: { "3": { engine: "codex", model: "gpt-5" } } } });
    expect(taskRoute(s, task({ level: 3 }))).toEqual({ engine: "codex", model: "gpt-5" });
    expect(taskRoute(s, task({ level: 3, model: "claude:sonnet" }))).toEqual({ engine: "claude", model: "sonnet" });
    expect(taskRoute(s, task({}))).toBeNull();
    const withProfiles = { ...s, teams: { ui: { name: "ui", profile: "hizli" } }, settings: { ...s.settings, team: { "3": { engine: "codex", model: "gpt-5", profile: "titiz" } }, profiles: { titiz: { name: "titiz", engine: "claude", model: "opus" }, hizli: { name: "hizli", engine: "claude", model: "haiku" } } } } as unknown as typeof s;
    expect(taskRoute(withProfiles, task({ level: 3 }))).toEqual({ engine: "claude", model: "opus" });
    expect(taskRoute(withProfiles, task({ level: 3, team: "ui" }))).toEqual({ engine: "claude", model: "haiku" });
  });

  it("cardState tells waiting todo tasks from queued ones", () => {
    const s = stateWith({ tasks: [task({ id: 1 }), task({ id: 2, dependsOn: [1] })] });
    expect(cardState(s, s.tasks[0]!)).toEqual({ cls: "queue", label: "Sırada" });
    expect(cardState(s, s.tasks[1]!)).toEqual({ cls: "wait", label: "Bekliyor" });
    expect(cardState(s, task({ status: "review" })).label).toBe("Onay bekliyor");
  });

  it("tasksFor treats an archived filter as all and leaves archived tasks out", () => {
    const s = stateWith({
      projects: { a: {}, b: { archivedAt: "2026-01-01T00:00:00Z" } },
      tasks: ["a", "b", "gone"].map((project, i) => task({ id: i + 1, project })),
    });
    expect(tasksFor(s, "b").map(t => t.project)).toEqual(["a", "gone"]);
    expect(tasksFor(s, "").map(t => t.project)).toEqual(["a", "gone"]);
  });

  it("cardMeta says a waiting task of a removed project will not start", () => {
    const s = stateWith({ projects: { a: {} } });
    const note = "Projesi listede yok, başlamaz";
    expect(cardMeta(s, task({ project: "gone" }), "")).toContain(note);
    expect(cardMeta(s, task({ project: "constructor" }), "")).toContain(note);
    expect(cardMeta(s, task({ project: "a" }), "")).not.toContain(note);
    expect(cardMeta(s, task({}), "")).not.toContain(note);
    expect(cardMeta(s, task({ project: "gone", status: "done" }), "")).not.toContain(note);
  });

  it("cardMeta names the project only when all projects are shown", () => {
    const s = stateWith({ projects: { p: {} } });
    expect(cardMeta(s, task({ project: "p", priority: "high" }), "")).toEqual(["Öncelik: Yüksek", "Proje: p"]);
    expect(cardMeta(s, task({ project: "p" }), "p")).toEqual(["Öncelik: Orta"]);
  });
});

describe("colClass", () => {
  it("marks empty columns, but never todo", () => {
    expect(colClass("blocked", 0, false)).toBe("col st-blocked empty");
    expect(colClass("blocked", 2, false)).toBe("col st-blocked");
    expect(colClass("todo", 0, false)).toBe("col st-todo");
  });
  it("marks the column a card is dragged over", () => {
    expect(colClass("done", 0, true)).toBe("col st-done empty over");
  });
});
