import { describe, expect, it } from "vitest";
import type { ApiState, Project, Run, Task } from "../api/types";
import { filteredTaskCount, headerMetrics, navCounts, pageCount, pauseHint, projectNames, runsActive, usedUpBudgets, validProjectFilter, visibleTasks, who } from "./derive";

const NOW = Date.now();

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: NOW, running: [], managerBusy: false, live: {},
    ...partial,
  } as unknown as ApiState;
}

const task = (status: string, ageMs: number, extra: Partial<Task> = {}) =>
  ({ id: 1, status, createdAt: new Date(NOW - ageMs).toISOString(), ...extra }) as Task;
const run = (id: number, kind: string, status = "running") => ({ id, kind, status }) as Run;

describe("derive", () => {
  it("runsActive needs status running and an id in running", () => {
    const s = stateWith({ runs: [run(1, "worker"), run(2, "worker"), run(3, "plan", "ok")], running: [1, 3] });
    expect(runsActive(s).map(r => r.id)).toEqual([1]);
  });

  it("headerMetrics counts todo, new, busy workers, review and locks", () => {
    const tasks = [task("todo", 0), task("todo", 2 * 3600_000), task("review", 0)];
    const s = stateWith({ tasks, runs: [run(1, "worker"), run(2, "plan")], running: [1, 2], locks: { a: {}, b: {} } });
    expect(headerMetrics(s)).toEqual({ todo: 2, newLastHour: 2, busy: 1, review: 1, locks: 2 });
    expect(headerMetrics(stateWith({ tasks }))).toMatchObject({ todo: 2, newLastHour: 2, review: 1 });
    expect(headerMetrics(stateWith({ tasks: [task("todo", 0), task("todo", 2 * 3600_000), task("review", 2 * 3600_000)] })))
      .toMatchObject({ todo: 2, newLastHour: 1, review: 1 });
  });

  it("navCounts reports open tasks, live workers and usage warnings", () => {
    expect(navCounts(stateWith({}))).toEqual({});
    const s = stateWith({
      runs: [run(1, "worker"), run(2, "worker")], running: [1, 2],
      tasks: [{ id: 1, status: "todo" }, { id: 2, status: "done" }],
    });
    expect(navCounts(s, 1)).toEqual({ board: "1", live: "2", usage: "1" });
  });

  it("pageCount names the count beside each page title", () => {
    const s = stateWith({ tasks: [{ id: 1, project: "p1" }, { id: 2 }], projects: { p1: {} }, teams: { t1: {} }, skills: { a: {}, b: {} } });
    expect(pageCount(s, "board", "")).toBe("2 görev");
    expect(pageCount(s, "board", "p1")).toBe("1 görev");
    expect(pageCount(s, "projects", "")).toBeNull();
    expect(pageCount(s, "teams", "")).toBe("1 takım");
    expect(pageCount(s, "skills", "")).toBe("2 beceri");
    expect(pageCount(s, "usage", "")).toBeNull();
  });

  it("validProjectFilter falls back to empty for unknown projects", () => {
    const s = stateWith({ projects: { p1: {} as Project } });
    expect(validProjectFilter(s, "gone")).toBe("");
    expect(validProjectFilter(s, "p1")).toBe("p1");
    expect(validProjectFilter(s, "")).toBe("");
  });

  it("filteredTaskCount filters by project", () => {
    const s = stateWith({
      projects: { p1: {} },
      tasks: [task("todo", 0, { project: "p1" }), task("todo", 0, { project: "p2" }), task("done", 0)],
    });
    expect(filteredTaskCount(s, "")).toBe(3);
    expect(filteredTaskCount(s, "p1")).toBe(1);
  });

  // "a" is active, "b" archived, "gone" no longer registered; one todo task each.
  const archive = () => stateWith({
    projects: { a: {}, b: { archivedAt: "2026-01-01T00:00:00Z" } },
    tasks: ["a", "b", "gone"].map((project, i) => task("todo", 0, { id: i + 1, project })),
  });

  it("visibleTasks leaves out tasks of archived projects only", () => {
    expect(visibleTasks(archive()).map(t => t.project)).toEqual(["a", "gone"]);
  });

  it("projectNames lists active in stored order and archived newest first", () => {
    const s = stateWith({ projects: { older: { archivedAt: "2026-01-01T00:00:00Z" }, a: {}, newer: { archivedAt: "2026-02-01T00:00:00Z" }, c: {} } });
    expect(projectNames(s)).toEqual({ active: ["a", "c"], archived: ["newer", "older"] });
  });

  it("counts and the project filter leave the archive out", () => {
    const s = archive();
    expect(validProjectFilter(s, "b")).toBe("");
    expect(headerMetrics(s)).toMatchObject({ todo: 2, newLastHour: 2 });
    expect(navCounts(s).board).toBe("2");
    expect([filteredTaskCount(s, ""), filteredTaskCount(s, "a"), filteredTaskCount(s, "b")]).toEqual([2, 1, 1]);
    expect(headerMetrics(stateWith({ projects: s.projects, tasks: [task("review", 0, { project: "b" })] })).review).toBe(0);
  });

  it("usedUpBudgets leaves out archived projects and keeps the overall budget", () => {
    const over = (project: string | null, isOver = true) => ({ project, over: isOver });
    const s = { ...archive(), budgets: [over(null), over("a"), over("b"), over("gone", false)] } as unknown as ApiState;
    expect(usedUpBudgets(s).map(b => b.project)).toEqual([null, "a"]);
    expect(usedUpBudgets(archive())).toEqual([]);
  });

  it("pauseHint omits the finishing part when nothing runs", () => {
    expect(pauseHint(3, 0)).toBe("3 görev bekliyor · Devam edince kaldığı yerden sürer.");
    expect(pauseHint(3, 2)).toBe("3 görev bekliyor · 2 iş bitiyor, yenisi başlamaz · Devam edince kaldığı yerden sürer.");
  });

  it("who shows the display name for me only", () => {
    const s = stateWith({});
    expect(who(s, s.me)).toBe(s.displayName);
    expect(who(s, "bob")).toBe("bob");
  });
});

describe("agentRuns", () => {
  it("does not take the memory agent for the manager", async () => {
    const { agentRuns } = await import("./derive");
    const run = (id: number, kind: string) => ({ id, kind }) as unknown as Parameters<typeof agentRuns>[0][number];
    const only = agentRuns([run(1, "memory"), run(2, "worker")]);
    expect(only.manager).toBeUndefined();
    expect(only.memory?.id).toBe(1);
    expect(only.workers.map(r => r.id)).toEqual([2]);
    expect(agentRuns([run(1, "memory"), run(3, "plan")]).manager?.id).toBe(3);
  });
});
