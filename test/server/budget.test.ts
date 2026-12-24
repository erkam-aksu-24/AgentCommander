import { describe, expect, it } from "vitest";
import { budgetStates, dayStart, overBudget, parseBudget } from "../../src/budget.js";
import { computeUsage } from "../../src/usage.js";
import type { Project, Run, Settings } from "../../src/store.js";

const NOW = new Date(2026, 5, 10, 15, 0, 0).getTime();
const store = (o: { all?: object; projects?: Record<string, object>; spend?: { project: string | null; usd: number; tokens: number }[] }) => ({
  settings: { get: () => ({ budget: o.all }) as Settings },
  projects: { all: () => Object.fromEntries(Object.entries(o.projects ?? {}).map(([name, budget]) => [name, { name, budget }])) as unknown as Record<string, Project> },
  runs: { spend: (since: string) => { expect(since).toBe(dayStart(NOW)); return o.spend ?? []; } }
}) as unknown as Parameters<typeof budgetStates>[0];

describe("parseBudget", () => {
  it("reads numbers and number texts; empty and zero mean no limit", () => {
    expect(parseBudget({ usd: "2.505", tokens: 1000.9 })).toEqual({ usd: 2.51, tokens: 1000 });
    for (const x of [null, {}, { usd: "", tokens: null }, { usd: 0, tokens: "0" }]) expect(parseBudget(x)).toEqual({});
  });
  it("refuses anything that is not a limit, and a limit that would round to none", () => {
    for (const x of [undefined, 5, [], { usd: "abc" }, { usd: -1 }, { usd: 100_001 }, { tokens: NaN }, { usd: true }, { usd: 0.001 }, { tokens: 0.5 }]) expect(parseBudget(x)).toBeNull();
  });
});

describe("budgetStates", () => {
  const spend = [{ project: null, usd: 1, tokens: 10 }, { project: "a", usd: 2, tokens: 500 }, { project: "b", usd: 0, tokens: 90 }];
  it("does not query anything when no budget is set", () => {
    expect(budgetStates(store({ projects: { a: undefined as never }, spend }), NOW)).toEqual([]);
  });
  it("the overall budget counts every run and holds back every project", () => {
    const s = budgetStates(store({ all: { usd: 3 }, spend }), NOW);
    expect(s).toEqual([{ project: null, spent: { usd: 3, tokens: 600 }, limit: { usd: 3 }, over: true }]);
    expect(overBudget(s, "b")).toBe(true);
    expect(overBudget(s)).toBe(true);
  });
  it("a project's budget holds back only that project; either limit is enough", () => {
    const s = budgetStates(store({ all: { usd: 50 }, projects: { a: { usd: 9, tokens: 500 }, b: { tokens: 91 } }, spend }), NOW);
    expect(s.map(x => [x.project, x.over])).toEqual([[null, false], ["a", true], ["b", false]]);
    expect([overBudget(s, "a"), overBudget(s, "b"), overBudget(s)]).toEqual([true, false, false]);
  });
});

describe("computeUsage tokens", () => {
  const run = (o: Partial<Run>): Run => ({ id: 1, taskId: 1, agent: "w", model: "claude:x", engine: "claude", status: "ok", workdir: "", output: "", startedAt: new Date(NOW - 3600_000).toISOString(), endedAt: new Date(NOW).toISOString(), ...o });
  it("sums per engine and per project and counts runs without numbers", () => {
    const yesterday = new Date(NOW - 86_400_000).toISOString();
    const r = computeUsage([
      run({ project: "a", usage: { tokens: 100, costUsd: 0.5 } }), run({ project: "a", startedAt: yesterday, usage: { tokens: 50 } }),
      run({ project: "b" }), run({ status: "running", endedAt: undefined })
    ], { now: NOW });
    const e = r.engines.find(x => x.engine === "claude")!;
    expect([e.today.tokens, e.period.tokens, e.period.costUsd, e.period.noData]).toEqual([100, 150, 0.5, 1]);
    expect(r.projects.map(p => [p.project, p.today.tokens, p.period.tokens, p.period.noData])).toEqual([["a", 100, 150, 0], ["b", 0, 0, 1], [null, 0, 0, 0]]);
  });
});
