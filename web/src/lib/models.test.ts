import { describe, expect, it } from "vitest";
import type { ApiState, Profile, Run, Skill, Task } from "../api/types";
import { claudeBaseOptions, claudeLabel, defaultModel, EFFORT_OPTIONS, joinClaude, levelModelOptions, levelSkillInfo, levelUsage, nextLevels, profileBody, runKindTag, runLabel, splitAlias, splitList } from "./models";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false,
    ...partial,
  } as unknown as ApiState;
}

const tk = (id: number, status: Task["status"], level?: number, title = ""): Task => ({ id, status, level, title }) as Task;
const sk = (name: string, size: number, extra: Partial<Skill> = {}): Skill => ({ name, size, global: false, ...extra }) as Skill;
const run = (partial: Partial<Run>): Run => ({ id: 1, ...partial }) as Run;

const s = stateWith({
  tasks: [tk(1, "todo", 2), tk(2, "done", 2), tk(3, "todo"), tk(7, "todo", 4, "Login")],
  skills: {
    a: sk("a", 4096, { levels: [2] }),
    b: sk("b", 6144, { levels: [2, 3] }),
    g: sk("g", 6144, { global: true }),
    c: sk("c", 9999),
  },
});

describe("models helpers", () => {
  it("splitAlias / joinClaude", () => {
    expect(splitAlias("opus-high")).toEqual({ base: "opus", effort: "high" });
    expect(splitAlias("sonnet")).toEqual({ base: "sonnet", effort: "" });
    expect(splitAlias("weird-name")).toEqual({ base: "weird-name", effort: "" });
    expect(joinClaude("opus", "xhigh")).toBe("opus-xhigh");
    expect(joinClaude("haiku", "")).toBe("haiku");
  });
  it("claudeBaseOptions", () => {
    expect(claudeBaseOptions(["haiku", "haiku-low", "sonnet", "sonnet-max", "opus", "opus-high"], "opus-high")).toEqual(["haiku", "sonnet", "opus"]);
    expect(claudeBaseOptions(["haiku", "opus"], "fable-high")).toEqual(["haiku", "opus", "fable"]);
    expect(EFFORT_OPTIONS.map(o => o.id)).toEqual(["", "low", "medium", "high", "xhigh", "max"]);
  });
  it("claudeLabel", () => {
    expect(claudeLabel("opus-high")).toBe("Claude Opus (High)");
    expect(claudeLabel("sonnet")).toBe("Claude Sonnet");
    expect(claudeLabel("haiku-xhigh")).toBe("Claude Haiku (XHigh)");
    expect(claudeLabel("weird_name")).toBe("Claude weird_name");
  });
  it("defaultModel", () => {
    expect(defaultModel("claude", 5, [])).toBe("opus-high");
    expect(defaultModel("claude", 9, [])).toBe("sonnet");
    expect(defaultModel("agy", 1, [])).toBe("gemini-3.8-flash-low");
    expect(defaultModel("agy", 1, [{ id: "x" }, { id: "gemini-3.8-flash-low" }])).toBe("gemini-3.8-flash-low");
    expect(defaultModel("agy", 1, [{ id: "x" }, { id: "y" }])).toBe("x");
  });
  it("levelModelOptions keeps an unknown current agy model", () => {
    expect(levelModelOptions("agy", "old-id", [{ id: "a", name: "A" }], [])).toEqual([{ id: "a", name: "A" }, { id: "old-id", name: "old-id" }]);
    expect(levelModelOptions("agy", "a", [{ id: "a", name: "A" }], [])).toEqual([{ id: "a", name: "A" }]);
    expect(levelModelOptions("claude", "opus", [], ["opus", "opus-high"])).toEqual([{ id: "opus", name: "Claude Opus" }, { id: "opus-high", name: "Claude Opus (High)" }]);
  });
  it("levelModelOptions keeps a current claude alias missing from the list", () => {
    const opts = levelModelOptions("claude", "sonnet-high", [], ["haiku", "sonnet", "opus"]);
    expect(opts).toHaveLength(4);
    expect(opts[opts.length - 1]).toEqual({ id: "sonnet-high", name: "Claude Sonnet (High)" });
    expect(levelModelOptions("claude", "sonnet", [], ["haiku", "sonnet", "opus"])).toHaveLength(3);
    expect(levelModelOptions("claude", "", [], ["haiku", "sonnet", "opus"])).toHaveLength(3);
  });
  it("levelUsage and levelSkillInfo", () => {
    expect(levelUsage(s, 2)).toEqual({ open: 1, total: 2, skills: 2 });
    expect(levelUsage(s, 3)).toEqual({ open: 1, total: 1, skills: 1 });
    expect(levelSkillInfo(s, 2)).toEqual({ applied: 2, globals: 1, kb: 16, over: true });
    expect(levelSkillInfo(s, 4)).toEqual({ applied: 0, globals: 1, kb: 6, over: false });
  });
  it("nextLevels", () => {
    expect(nextLevels(undefined, 3, true)).toEqual([3]);
    expect(nextLevels([5, 1], 3, true)).toEqual([1, 3, 5]);
    expect(nextLevels([1, 3], 3, true)).toEqual([1, 3]);
    expect(nextLevels([1, 3], 3, false)).toEqual([1]);
  });
  it("runLabel and runKindTag", () => {
    expect(runLabel(s, run({ kind: "plan", project: "web" }))).toBe("Plan: web");
    expect(runLabel(s, run({ kind: "interview", project: "web" }))).toBe("Tanımlama: web");
    expect(runLabel(s, run({ kind: "chat" }))).toBe("Mesaja yanıt");
    expect(runLabel(s, run({ kind: "review" }))).toBe("İnceleme");
    expect(runLabel(s, run({ kind: "worker", taskId: 7 }))).toBe("#7 Login");
    expect(runLabel(s, run({ kind: "worker", taskId: 99 }))).toBe("Görev");
    expect(runKindTag("triage")).toBe("TRİYAJ");
    expect(runKindTag("interview")).toBe("TANIMLAMA");
    expect(runKindTag(undefined)).toBe("İŞÇİ");
  });
  it("splitList", () => {
    expect(splitList(" read_url(a)\n\n write_file(b) \n", "lines")).toEqual(["read_url(a)", "write_file(b)"]);
    expect(splitList("git, npm  node,,", "commas")).toEqual(["git", "npm", "node"]);
  });
  it("profileBody overrides fields", () => {
    const p = { name: "ide", model: "m", enabled: true, skills: ["x"], project: undefined, extraInstructions: "" } as unknown as Profile;
    expect(profileBody(p, { enabled: false })).toEqual({ name: "ide", model: "m", enabled: false, skills: ["x"], project: "", extraInstructions: "" });
  });
});
