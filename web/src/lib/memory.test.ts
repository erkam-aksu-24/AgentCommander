import { describe, expect, it } from "vitest";
import type { MemorySettings, Run } from "../api/types";
import { ADD_KINDS, emptyText, lastRun, limitValue, runBlock, sortedNotes, sourceText, targetChoice, targetReady, targetText, toggleLevel } from "./memory";

const settings: MemorySettings = { enabled: true, everyMessages: 10, idleMinutes: 10, minIntervalMinutes: 30, agent: { engine: "claude", model: "haiku" } };
const view = { agentRunning: false, waiting: 3 };

describe("memory", () => {
  it("says why the memory agent cannot be started now", () => {
    expect(runBlock(settings, view)).toBeNull();
    expect(runBlock({ ...settings, enabled: false }, view)).toBe("off");
    expect(runBlock({ ...settings, agent: undefined }, view)).toBe("noAgent");
    expect(runBlock(settings, { ...view, agentRunning: true })).toBe("busy");
    expect(runBlock(settings, { ...view, waiting: 0 })).toBe("nothing");
  });

  it("tells how the last finished run of the project went", () => {
    const run = (id: number, status: string, output: string, project?: string) => ({ id, kind: "memory", status, output, project }) as unknown as Run;
    const runs = [run(3, "running", "", "shop"), run(2, "error", "log\nno login\n", "shop"), run(1, "ok", "done", "shop"), run(4, "ok", "general done")];
    expect(lastRun(runs, "shop")).toEqual({ failed: true, text: "no login" });
    expect(lastRun(runs, "")).toEqual({ failed: false, text: "general done" });
    expect(lastRun(runs, "blog")).toBeNull();
  });

  it("accepts only whole numbers within the limits", () => {
    expect(limitValue("everyMessages", "25")).toBe(25);
    expect(limitValue("minIntervalMinutes", "0")).toBe(0);
    for (const bad of ["", " ", "0", "201", "1.5", "abc"]) expect(limitValue("everyMessages", bad)).toBeNull();
  });

  it("names a source and adds its date when known", () => {
    expect(sourceText({ type: "message", id: 12 })).toBe("mesaj #12");
    expect(sourceText({ type: "task", id: 7 })).toBe("görev #TSK-007");
    expect(sourceText({ type: "panel", id: 0, at: "2026-03-05T12:00:00Z" })).toMatch(/^panel · 5 Mar 2026/);
  });

  it("tells the empty states apart", () => {
    const texts = [emptyText("x", "active", "shop"), emptyText("", "stale", "shop"), emptyText("", "active", "shop"), emptyText("", "active", "")];
    expect(new Set(texts).size).toBe(4);
  });

  it("does not offer summaries for adding", () => {
    expect(ADD_KINDS).not.toContain("summary");
    expect(ADD_KINDS).toContain("profile");
  });

  it("edits whom a rule is for", () => {
    expect([undefined, { role: "manager" }, { role: "worker" }, { role: "worker", levels: [] }].map(x => targetChoice(x as never))).toEqual(["all", "manager", "worker", "levels"]);
    const five = toggleLevel(undefined, 5);
    expect(toggleLevel(five, 2)).toEqual({ role: "worker", levels: [2, 5] });
    expect([undefined, five, toggleLevel(five, 5)].map(targetReady)).toEqual([true, true, false]);
    expect([targetText(five), targetText({ role: "manager" })]).toEqual(["İşçiler · seviye 5", "Üst ajan"]);
  });

  it("lists shared notes newest first", () => {
    const note = (updatedAt: string) => ({ content: "", updatedBy: "manager", updatedAt });
    expect(sortedNotes({ old: note("2026-01-01"), new: note("2026-02-01") }).map(([k]) => k)).toEqual(["new", "old"]);
  });
});
