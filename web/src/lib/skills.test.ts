import { describe, expect, it } from "vitest";
import type { ApiState, Skill } from "../api/types";
import {
  countText, filterSkills, moreText, nameFromFile, needsSizeConfirm, sizeConfirmText, targetBody, toggleLevel,
} from "./skills";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false, live: {},
    ...partial,
  } as unknown as ApiState;
}

const sk = (name: string, extra: Partial<Skill>): Skill => ({ name, global: false, updatedAt: "", ...extra }) as Skill;

const s = stateWith({
  skills: {
    a: sk("a", { global: true, size: 1000 }),
    b: sk("b", { levels: [2], size: 9000, description: "Design" }),
    c: sk("c", { manager: true, size: 100 }),
    d: sk("d", { size: 20000 }),
  },
});

describe("skills", () => {
  it("isApplied and filterSkills", () => {
    expect(filterSkills(s.skills, "", false).map(k => k.name)).toEqual(["a", "b", "c", "d"]);
    expect(filterSkills(s.skills, "", true).map(k => k.name)).toEqual(["a", "b", "c"]);
    expect(filterSkills(s.skills, "design", false).map(k => k.name)).toEqual(["b"]);
    expect(filterSkills(s.skills, "design", true).map(k => k.name)).toEqual(["b"]);
  });
  it("countText and moreText", () => {
    expect(countText(3, 465)).toBe("3 / 465 beceri");
    expect(moreText(417)).toBe("Daha fazla göster (417 kaldı)");
  });
  it("targetBody merges the patch", () => {
    expect(targetBody(s.skills.b, { manager: true })).toEqual({ name: "b", global: false, manager: true, levels: [2] });
    expect(targetBody(s.skills.a, { levels: [1, 3] })).toEqual({ name: "a", global: true, manager: false, levels: [1, 3] });
  });
  it("needsSizeConfirm only when adding to a skill over 8 KB", () => {
    expect(needsSizeConfirm(s.skills.b, { global: true })).toBe(true);
    expect(needsSizeConfirm(s.skills.b, { levels: [2, 5] })).toBe(true);
    expect(needsSizeConfirm(s.skills.b, { levels: [] })).toBe(false);
    expect(needsSizeConfirm(s.skills.b, { manager: false })).toBe(false);
    expect(needsSizeConfirm(s.skills.c, { global: true })).toBe(false);
    expect(sizeConfirmText(s.skills.d)).toBe("d 20 KB; hedef ajanların her istemine eklenir ve yer kaplar (istem sınırı küçüktür). Yine de eklensin mi?");
  });
  it("toggleLevel", () => {
    expect(toggleLevel(undefined, 3)).toEqual([3]);
    expect(toggleLevel([5, 1], 3)).toEqual([1, 3, 5]);
    expect(toggleLevel([1, 3], 3)).toEqual([1]);
  });
  it("nameFromFile", () => {
    expect(nameFromFile("SKILL.md")).toBe("SKILL");
    expect(nameFromFile("my.notes.txt")).toBe("my.notes");
    expect(nameFromFile("x".repeat(80) + ".md")).toBe("x".repeat(60));
  });
});
