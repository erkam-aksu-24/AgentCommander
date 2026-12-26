import { describe, expect, it } from "vitest";
import type { ApiState, Skill, Task, Team } from "../api/types";
import { matchSkills, selectedKb, skillKb, teamBridges, teamOrder, teamPeers, teamRunState, teamSaveBody, teamState, teamTasks, waitingOn } from "./teams";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false, live: {},
    ...partial,
  } as unknown as ApiState;
}

const tm = (name: string, startAfter: string[], talksTo: string[] = []): Team =>
  ({ name, description: "", instructions: "", skills: [], startAfter, talksTo, createdAt: 0 }) as unknown as Team;
const tk = (id: number, team: string, status: Task["status"]): Task => ({ id, team, status }) as Task;
const sk = (name: string, description: string, source: string, size?: number): Skill =>
  ({ name, description, source, size }) as unknown as Skill;

const s = stateWith({
  teams: {
    api: tm("api", []),
    web: tm("web", ["api", "db"], ["api"]),
    db: tm("db", [], ["web"]),
    ops: tm("ops", ["db"]),
  },
  tasks: [tk(1, "api", "todo"), tk(2, "db", "done"), tk(3, "web", "todo")],
});

describe("teams", () => {
  it("teamTasks and waitingOn", () => {
    expect(teamTasks(s, "web").map(t => t.id)).toEqual([3]);
    expect(waitingOn(s, s.teams.web)).toEqual(["api"]);
    expect(waitingOn(s, s.teams.ops)).toEqual([]);
  });
  it("waitingOn skips tasks that are on hold (archived or removed project)", () => {
    const web = tm("web", ["api"]);
    const state = (project: string) => stateWith({
      projects: { b: { archivedAt: "2026-01-01T00:00:00Z" }, a: {} },
      teams: { api: tm("api", []), web },
      tasks: [{ ...tk(1, "api", "todo"), project }],
    });
    expect(waitingOn(state("b"), web)).toEqual([]);
    expect(waitingOn(state("gone"), web)).toEqual([]);
    expect(waitingOn(state("a"), web)).toEqual(["api"]);
  });
  it("teamState labels", () => {
    expect(teamState(s, s.teams.api)).toEqual({ cls: "", label: "Hemen başlar (paralel)" });
    expect(teamState(s, s.teams.web)).toEqual({ cls: "warn", label: "Bekliyor: api" });
    expect(teamState(s, s.teams.ops)).toEqual({ cls: "ok", label: "Sırası geldi" });
  });
  it("teamPeers is mutual and sorted", () => {
    expect(teamPeers(s, s.teams.web)).toEqual(["api", "db"]);
    expect(teamPeers(s, s.teams.api)).toEqual(["web"]);
    expect(teamPeers(s, s.teams.ops)).toEqual([]);
  });
  it("matchSkills needs every word, ignores case, sorts by name", () => {
    const k = { tdd: sk("tdd", "Test first", "superpowers"), figma: sk("figma", "Design files", "figma"), sec: sk("sec", "Security review", "") };
    expect(matchSkills(k, "").map(x => x.name)).toEqual(["figma", "sec", "tdd"]);
    expect(matchSkills(k, "  DESIGN ").map(x => x.name)).toEqual(["figma"]);
    expect(matchSkills(k, "review sec").map(x => x.name)).toEqual(["sec"]);
    expect(matchSkills(k, "superpowers test").map(x => x.name)).toEqual(["tdd"]);
    expect(matchSkills(k, "nothing")).toEqual([]);
  });
  it("matchSkills sorts by code unit like the old UI (uppercase first)", () => {
    const k = { b: sk("b", "", ""), Z: sk("Z", "", ""), a: sk("a", "", "") };
    expect(matchSkills(k, "").map(x => x.name)).toEqual(["Z", "a", "b"]);
  });
  it("matchSkills ignores missing description and source", () => {
    const k = { bare: { name: "bare" } as unknown as Skill, full: sk("full", "Real text", "src") };
    expect(matchSkills(k, "undef")).toEqual([]);
    expect(matchSkills(k, "bare").map(x => x.name)).toEqual(["bare"]);
  });
  it("selectedKb and skillKb", () => {
    const k = { a: sk("a", "", "", 2048), b: sk("b", "", "", 1536) };
    expect(selectedKb(k, ["a", "b", "gone"])).toBe(4); // (2048+1536)/1024 = 3.5 -> 4
    expect(selectedKb(k, [])).toBe(0);
    expect(skillKb(undefined)).toBe(1);
    expect(skillKb(300)).toBe(1);
    expect(skillKb(5000)).toBe(5);
  });
  it("teamSaveBody drops a deleted project and deleted startAfter teams, keeps talksTo", () => {
    const st = stateWith({ projects: { live: {} }, teams: { a: tm("a", []), b: tm("b", []) } });
    const form = {
      name: "  a ", description: "d", project: "gone", profile: "gone", instructions: "i", skills: ["x"],
      startAfter: ["b", "dead"], talksTo: ["b", "dead"], ownsApi: true,
    };
    expect(teamSaveBody(st, form)).toEqual({ ...form, name: "a", project: "", profile: "", startAfter: ["b"] });
    expect(teamSaveBody(stateWith({ settings: { profiles: { p1: {} } } }), { ...form, profile: "p1" }).profile).toBe("p1");
    expect(teamSaveBody(st, { ...form, project: "live" }).project).toBe("live");
    expect(teamSaveBody(st, { ...form, project: "" }).project).toBe("");
  });

  it("teamSaveBody keeps an archived project: it is still registered", () => {
    const st = stateWith({ projects: { old: { archivedAt: "2026-01-01T00:00:00Z" } } });
    const form = { name: "a", description: "", project: "old", profile: "", instructions: "", skills: [], startAfter: [], talksTo: [], ownsApi: false };
    expect(teamSaveBody(st, form).project).toBe("old");
    expect(teamSaveBody(st, { ...form, project: "constructor" }).project).toBe("");
  });

  it("teamOrder counts start-after depth and survives cycles", () => {
    const a = tm("a", []), b = tm("b", ["a"]), c = tm("c", ["b", "a"]);
    const s = stateWith({ teams: { a, b, c } });
    expect([teamOrder(s, a), teamOrder(s, b), teamOrder(s, c)]).toEqual([1, 2, 3]);
    const x = tm("x", ["y"]), y = tm("y", ["x"]);
    expect(teamOrder(stateWith({ teams: { x, y } }), x)).toBe(3);
  });

  it("teamRunState shows running, waiting and finished teams", () => {
    const a = tm("a", []), b = tm("b", ["a"]);
    const s = stateWith({ teams: { a, b }, tasks: [tk(1, "a", "in_progress"), tk(2, "b", "todo")] });
    expect(teamRunState(s, a).label).toBe("Çalışıyor");
    expect(teamRunState(s, b).label).toBe("Bekliyor");
    expect(teamRunState(stateWith({ teams: { a }, tasks: [tk(1, "a", "done")] }), a).label).toBe("Bitti");
  });

  it("teamBridges lists each linked pair once", () => {
    const s = stateWith({ teams: { a: tm("a", [], ["b"]), b: tm("b", [], ["a"]), c: tm("c", [], ["a"]) } });
    expect(teamBridges(s)).toEqual([["a", "b"], ["a", "c"]]);
  });
});
