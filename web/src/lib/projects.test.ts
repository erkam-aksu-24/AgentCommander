import { describe, expect, it } from "vitest";
import type { ApiState, Project, Run, Task } from "../api/types";
import {
  addedProject, barHeight, isUploaded, latestPlanRun, levelCounts, planButton, planSaveBody, projectTasks, shownProject, statusCounts, suggestProjectName, tooBig,
} from "./projects";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false,
    ...partial,
  } as unknown as ApiState;
}

const task = (extra: Partial<Task>): Task => ({ id: 1, status: "todo", ...extra }) as Task;
const proj = (extra: Partial<Project>): Project => ({ ...extra }) as Project;
const run = (extra: Partial<Run>): Run => ({ id: 1, kind: "worker", ...extra }) as Run;

describe("projects", () => {
  it("statusCounts keeps order, drops zeros, gives percent", () => {
    const ts = [task({ status: "done" }), task({ status: "todo" }), task({ status: "done" }), task({ status: "review" })];
    expect(statusCounts(ts)).toEqual([
      { id: "todo", label: "Yapılacak", count: 1, pct: 25 },
      { id: "review", label: "İnceleme", count: 1, pct: 25 },
      { id: "done", label: "Bitti", count: 2, pct: 50 },
    ]);
    expect(statusCounts([])).toEqual([]);
  });
  it("levelCounts treats a missing level as 3", () => {
    expect(levelCounts([task({ level: 1 }), task({}), task({ level: 6 }), task({ level: 3 })])).toEqual([1, 0, 2, 0, 0, 1]);
  });
  it("barHeight has a 2px floor and survives max 0", () => {
    expect(barHeight(0, 5)).toBe(2);
    expect(barHeight(5, 5)).toBe(40);
    expect(barHeight(1, 3)).toBe(13);
    expect(barHeight(0, 0)).toBe(2);
  });
  it("projectTasks and latestPlanRun pick by project", () => {
    const s = stateWith({
      tasks: [task({ id: 1, project: "a" }), task({ id: 2, project: "b" }), task({ id: 3 })],
      runs: [
        run({ id: 1, kind: "plan", project: "a" }), run({ id: 2, kind: "worker", project: "a" }),
        run({ id: 3, kind: "plan", project: "a" }), run({ id: 4, kind: "plan", project: "b" }),
      ],
    });
    expect(projectTasks(s, "a").map(t => t.id)).toEqual([1]);
    expect(latestPlanRun(s, "a")?.id).toBe(3);
    expect(latestPlanRun(s, "zzz")).toBeUndefined();
  });
  it("isUploaded and tooBig", () => {
    expect(isUploaded({ where: "uploaded in the app" })).toBe(true);
    expect(isUploaded({ where: "in the project folder" })).toBe(false);
    expect(tooBig(25 * 1024 * 1024)).toBe(false);
    expect(tooBig(25 * 1024 * 1024 + 1)).toBe(true);
  });
  it("planButton", () => {
    expect(planButton(proj({ planStatus: "planning" }), false)).toEqual({ disabled: true, spinning: true, label: "Planlanıyor…" });
    expect(planButton(proj({ planStatus: "ready" }), false)).toEqual({ disabled: false, spinning: false, label: "Yeniden planla" });
    expect(planButton(proj({}), true)).toEqual({ disabled: true, spinning: false, label: "Planla" });
  });
  it("planSaveBody sends only edited drafts", () => {
    expect(planSaveBody("a", null, null)).toBeNull();
    expect(planSaveBody("a", "x", null)).toEqual({ name: "a", brief: "x" });
    expect(planSaveBody("a", "", "k")).toEqual({ name: "a", brief: "", conventions: "k" });
  });
});

describe("suggestProjectName", () => {
  it("uses the last folder name and keeps allowed characters", () => {
    expect(suggestProjectName(String.raw`C:\Users\me\My App_v2.1`)).toBe("My App_v2.1");
    expect(suggestProjectName("C:/work/api-server/")).toBe("api-server");
  });
  it("turns Turkish letters into ASCII and other characters into dashes", () => {
    expect(suggestProjectName(String.raw`C:\Masaüstü\Şirket Çağrı İşleri`)).toBe("Sirket Cagri Isleri");
    expect(suggestProjectName(String.raw`D:\x\a+b(c)`)).toBe("a-b-c");
  });
  it("is empty for a drive root and cut to 60 characters", () => {
    expect(suggestProjectName("C:\\")).toBe("");
    expect(suggestProjectName("C:/" + "a".repeat(80))).toBe("a".repeat(60));
  });
});

describe("shownProject and addedProject", () => {
  it("shownProject prefers selected, then filter, then first, else empty", () => {
    expect(shownProject(["a", "b"], "b", "a")).toBe("b");
    expect(shownProject(["a", "b"], "gone", "b")).toBe("b");
    expect(shownProject(["a", "b"], "", "")).toBe("a");
    expect(shownProject([], "a", "a")).toBe("");
  });
  it("addedProject returns the first newly added name, ignoring initial load", () => {
    expect(addedProject(["a"], ["a", "b"])).toBe("b");
    expect(addedProject(["a", "b"], ["a"])).toBe("");
    expect(addedProject([], ["a"])).toBe("");
    expect(addedProject(["a"], ["a"])).toBe("");
  });
});

