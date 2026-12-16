import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appendChannel, bridgeDir, bridgeOwner, channelSince, checkTeam, ensureBridge, peersOf, readBridge, startCycle, teamWaiting, TEAM_NAME_RE } from "../../src/teams.js";
import { COLLAB_DIR, type Task, type Team } from "../../src/store.js";

const team = (name: string, extra: Partial<Team> = {}): Team => ({ name, skills: [], startAfter: [], talksTo: [], createdAt: "2026-01-01T00:00:00Z", ...extra });
const teams = (...list: Team[]): Record<string, Team> => Object.fromEntries(list.map(t => [t.name, t]));
const task = (id: number, teamName: string | undefined, status: Task["status"]): Task =>
  ({ id, title: "t", description: "", status, team: teamName, assignee: null, createdBy: "x", createdAt: "", updatedAt: "", log: [] });

describe("TEAM_NAME_RE", () => {
  it("accepts Unicode letters and rejects empty / long / odd names", () => {
    expect(TEAM_NAME_RE.test("güvenlik kontrol")).toBe(true);
    expect(TEAM_NAME_RE.test("api_v2.x-1")).toBe(true);
    expect(TEAM_NAME_RE.test("")).toBe(false);
    expect(TEAM_NAME_RE.test("a".repeat(41))).toBe(false);
    expect(TEAM_NAME_RE.test("a/b")).toBe(false);
  });
});

describe("peersOf", () => {
  const s = { teams: teams(team("a", { talksTo: ["b", "ghost", "a"] }), team("b"), team("c", { talksTo: ["a"] })) };
  it("merges both directions, drops unknown teams and itself, sorts", () => {
    expect(peersOf(s, "a")).toEqual(["b", "c"]);
    expect(peersOf(s, "b")).toEqual(["a"]);
    expect(peersOf(s, "c")).toEqual(["a"]);
  });
  it("is empty for an unknown team", () => {
    expect(peersOf(s, "zzz")).toEqual([]);
  });
});

describe("bridgeDir / bridgeOwner", () => {
  it("is symmetric and sanitises names", () => {
    expect(bridgeDir("b", "a")).toBe(bridgeDir("a", "b"));
    expect(bridgeDir("a b", "c")).toBe(path.join(COLLAB_DIR, "bridges", "a_b__c"));
  });
  it("owner: ownsApi flag, then startAfter, then alphabetical", () => {
    expect(bridgeOwner({ teams: teams(team("a"), team("b", { ownsApi: true })) }, "a", "b")).toBe("b");
    expect(bridgeOwner({ teams: teams(team("a", { ownsApi: true }), team("b", { ownsApi: true })) }, "b", "a")).toBe("a");
    expect(bridgeOwner({ teams: teams(team("a", { startAfter: ["b"] }), team("b")) }, "a", "b")).toBe("b");
    expect(bridgeOwner({ teams: teams(team("a"), team("b", { startAfter: ["a"] })) }, "b", "a")).toBe("a");
    expect(bridgeOwner({ teams: teams(team("x"), team("m")) }, "x", "m")).toBe("m");
  });
});

describe("bridge files", () => {
  it("ensureBridge creates API.md and CHANNEL.md once and never overwrites", async () => {
    const dir = await ensureBridge("alpha", "beta");
    expect(await fs.readFile(path.join(dir, "API.md"), "utf8")).toContain("API contract: alpha <-> beta");
    await fs.writeFile(path.join(dir, "API.md"), "REAL CONTRACT");
    await ensureBridge("alpha", "beta");
    expect(await fs.readFile(path.join(dir, "API.md"), "utf8")).toBe("REAL CONTRACT");
  });

  it("appendChannel flattens newlines, caps length, and channelSince returns only new text", async () => {
    await ensureBridge("c1", "c2");
    const before = (await readBridge("c1", "c2")).channelSize;
    await appendChannel("c1", "c2", "c1 · task #1", "line one\n  line two");
    await appendChannel("c2", "c1", "c2 · task #2", "x".repeat(2000));
    const since = await channelSince("c1", "c2", before);
    const lines = since.split("\n");
    expect(lines[0]).toBe("[c1 · task #1] line one line two");
    expect(lines[1]!.length).toBe("[c2 · task #2] ".length + 1500);
    expect(await channelSince("c1", "c2", 10_000_000)).toBe("");
    expect(await channelSince("nope1", "nope2", 0)).toBe("");
  });

  it("readBridge truncates a long API.md and tails a long channel", async () => {
    const dir = await ensureBridge("r1", "r2");
    await fs.writeFile(path.join(dir, "API.md"), "A".repeat(5000));
    await fs.writeFile(path.join(dir, "CHANNEL.md"), "﻿" + "old\n" + "B".repeat(3000));
    const v = await readBridge("r1", "r2");
    expect(v.api).toContain("[API.md truncated here");
    expect(v.api.startsWith("A".repeat(4000))).toBe(true);
    expect(v.apiSize).toBe(5000);
    expect(v.channel.startsWith("…")).toBe(true);
    expect(v.channel).not.toContain("old");
    expect(v.channel).not.toContain("﻿");
  });
});

describe("teamWaiting", () => {
  const s = { teams: teams(team("db"), team("api", { startAfter: ["db"] })), tasks: [task(1, "db", "done"), task(2, "db", "review")] };
  it("lists startAfter teams that still have unfinished tasks", () => {
    expect(teamWaiting(s, task(3, "api", "todo"))).toEqual(["db"]);
  });
  it("is empty when all are done, or the task has no team", () => {
    expect(teamWaiting({ ...s, tasks: [task(1, "db", "done")] }, task(3, "api", "todo"))).toEqual([]);
    expect(teamWaiting(s, task(3, undefined, "todo"))).toEqual([]);
    expect(teamWaiting(s, task(3, "ghost", "todo"))).toEqual([]);
  });
});

describe("startCycle / checkTeam", () => {
  const ts = teams(team("a", { startAfter: ["b"] }), team("b", { startAfter: ["c"] }), team("c"));
  it("detects direct and indirect cycles", () => {
    expect(startCycle(ts, "c", ["a"])).toBe(true);
    expect(startCycle(ts, "c", ["c"])).toBe(true);
    expect(startCycle(ts, "d", ["a"])).toBe(false);
  });
  it("checkTeam returns null for a valid team", () => {
    expect(checkTeam(ts, { s1: {} }, { name: "d", startAfter: ["a"], skills: ["s1"] })).toBeNull();
  });
  it("checkTeam reports bad name, unknown skill / team, and cycles", () => {
    expect(checkTeam(ts, {}, { name: "", startAfter: [], skills: [] })).toMatch(/Takım adı/);
    expect(checkTeam(ts, {}, { name: "d", startAfter: [], skills: ["x"] })).toMatch(/Bilinmeyen beceri: x/);
    expect(checkTeam(ts, { toString: undefined }, { name: "d", startAfter: [], skills: ["toString"] })).toMatch(/Bilinmeyen beceri/);
    expect(checkTeam(ts, {}, { name: "d", startAfter: ["zz"], skills: [] })).toMatch(/Bilinmeyen takım: zz/);
    expect(checkTeam(ts, {}, { name: "c", startAfter: ["a"], skills: [] })).toMatch(/döngü/);
  });
});
