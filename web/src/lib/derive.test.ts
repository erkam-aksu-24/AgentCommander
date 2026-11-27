import { describe, expect, it } from "vitest";
import type { ApiState, Project, Run, Task } from "../api/types";
import { agentNames, filteredTaskCount, headerMetrics, isOnline, navCounts, pauseHint, runsActive, validProjectFilter, who } from "./derive";

const NOW = Date.now();

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: NOW, running: [], managerBusy: false,
    ...partial,
  } as unknown as ApiState;
}

const task = (status: string, ageMs: number, extra: Partial<Task> = {}) =>
  ({ id: 1, status, createdAt: new Date(NOW - ageMs).toISOString(), ...extra }) as Task;
const run = (id: number, kind: string, status = "running") => ({ id, kind, status }) as Run;

describe("derive", () => {
  it("isOnline uses a 5 minute window", () => {
    const s = stateWith({});
    expect(isOnline(s, { lastSeen: new Date(NOW - 4 * 60_000).toISOString() })).toBe(true);
    expect(isOnline(s, { lastSeen: new Date(NOW - 6 * 60_000).toISOString() })).toBe(false);
  });

  it("runsActive needs status running and an id in running", () => {
    const s = stateWith({ runs: [run(1, "worker"), run(2, "worker"), run(3, "plan", "ok")], running: [1, 3] });
    expect(runsActive(s).map(r => r.id)).toEqual([1]);
  });

  it("agentNames drops me, system and manager agents, then adds profiles", () => {
    const s = stateWith({
      agents: { you: {}, dispatcher: {}, manager: {}, sys: { role: "system" }, ag1: {} },
      profiles: { ide1: {}, ag1: {} },
    });
    expect(agentNames(s)).toEqual(["ag1", "ide1"]);
    expect(agentNames(stateWith({ agents: { you: {}, dispatcher: {}, ag1: {} }, profiles: { ide1: {} } }))).toEqual(["ag1", "ide1"]);
  });

  it("headerMetrics counts todo, new, busy workers, review and locks", () => {
    const tasks = [task("todo", 0), task("todo", 2 * 3600_000), task("review", 0)];
    const s = stateWith({ tasks, runs: [run(1, "worker"), run(2, "plan")], running: [1, 2], locks: { a: {}, b: {} } });
    expect(headerMetrics(s)).toEqual({ todo: 2, newLastHour: 2, busy: 1, review: 1, locks: 2 });
    expect(headerMetrics(stateWith({ tasks }))).toMatchObject({ todo: 2, newLastHour: 2, review: 1 });
    expect(headerMetrics(stateWith({ tasks: [task("todo", 0), task("todo", 2 * 3600_000), task("review", 2 * 3600_000)] })))
      .toMatchObject({ todo: 2, newLastHour: 1, review: 1 });
  });

  it("navCounts reports live, projects, teams and the manager model", () => {
    expect(navCounts(stateWith({}))).toEqual({ team: "opus" });
    const s = stateWith({
      runs: [run(1, "worker"), run(2, "worker")], running: [1, 2],
      projects: { p1: {}, p2: {}, p3: {} }, teams: { t1: {} },
    });
    expect(navCounts(s)).toEqual({ live: "2", projects: "3", teams: "1", team: "opus" });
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
