import { describe, expect, it } from "vitest";
import type { Run } from "../../../src/store";
import { computeUsage, engineOf, isQuotaError, localDate } from "../../../src/usage";
import { avgDur, budgetRows, errorRate, fmtLong, fmtRunUsage, fmtSpend, limitPct } from "./usage";

const NOW = new Date(2026, 11, 5, 18, 0, 0).getTime();
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600_000).toISOString();
let id = 0;
function run(p: Partial<Run> & { h: number; min?: number }): Run {
  const { h, min = 2, ...rest } = p;
  return {
    id: ++id, taskId: 1, agent: "w", model: "m", startedAt: at(h), endedAt: new Date(Date.parse(at(h)) + min * 60_000).toISOString(),
    status: "ok", workdir: "", output: "", kind: "worker", engine: "claude", ...rest
  };
}

describe("engineOf", () => {
  it("uses the engine field, then the model prefix, then agy", () => {
    expect(engineOf({ engine: "codex", model: "x" })).toBe("codex");
    expect(engineOf({ model: "claude:opus" })).toBe("claude");
    expect(engineOf({ model: "gemini-4-hydrogen-low" })).toBe("agy");
  });
});

describe("isQuotaError", () => {
  it("matches common quota texts only on failed runs", () => {
    expect(isQuotaError({ status: "error", output: "Error: 429 Too Many Requests" })).toBe(true);
    expect(isQuotaError({ status: "error", output: "You've hit your usage limit" })).toBe(true);
    expect(isQuotaError({ status: "error", output: "RESOURCE_EXHAUSTED" })).toBe(true);
    expect(isQuotaError({ status: "ok", output: "quota" })).toBe(false);
    expect(isQuotaError({ status: "error", output: "syntax error" })).toBe(false);
  });
});

describe("computeUsage", () => {
  it("counts runs, durations and errors per engine for today and the period", () => {
    const runs = [
      run({ h: 1, min: 3 }),
      run({ h: 2, min: 1, status: "error", output: "boom" }),
      run({ h: 3, stopped: true, status: "error" }),
      run({ h: 48, engine: "agy", min: 10 }),
      run({ h: 24 * 20, engine: "agy" }), // outside 7 days
      run({ h: 0.5, kind: "review", engine: "claude", endedAt: undefined, status: "running" }),
    ];
    const r = computeUsage(runs, { now: NOW, days: 7, engines: ["claude", "agy", "codex"] });
    const c = r.engines.find(e => e.engine === "claude")!;
    expect(c.today).toMatchObject({ runs: 4, ok: 1, errors: 1, stopped: 1, running: 1 });
    expect(c.today.durationMs).toBe((3 + 1 + 2 + 30) * 60_000);
    expect(c.workerRuns).toBe(3);
    expect(c.managerRuns).toBe(1);
    expect(c.lastError?.text).toBe("boom");
    const a = r.engines.find(e => e.engine === "agy")!;
    expect(a.today.runs).toBe(0);
    expect(a.period.runs).toBe(1);
    expect(a.daily).toHaveLength(7);
    expect(a.daily.find(d => d.date === localDate(NOW - 48 * 3600_000))?.runs).toBe(1);
    expect(r.engines.find(e => e.engine === "codex")?.period.runs).toBe(0);
  });

  it("warns on a recent quota error until a later run succeeds", () => {
    const quota = run({ h: 1, engine: "codex", status: "error", output: "stream error: rate limit exceeded" });
    let r = computeUsage([quota], { now: NOW });
    expect(r.engines[0]).toMatchObject({ engine: "codex", warning: "quota" });
    expect(r.engines[0].period.quotaHits).toBe(1);
    r = computeUsage([quota, run({ h: 0.5, engine: "codex" })], { now: NOW });
    expect(r.engines[0].warning).toBe("ok");
    r = computeUsage([run({ h: 10, engine: "codex", status: "error", output: "429" })], { now: NOW });
    expect(r.engines[0].warning).toBe("ok"); // older than QUOTA_RECENT_MS
  });

  it("warns near and over the daily limit", () => {
    const runs = Array.from({ length: 4 }, (_, i) => run({ h: i + 0.1 }));
    expect(computeUsage(runs, { now: NOW, limits: { claude: 5 } }).engines[0].warning).toBe("near");
    expect(computeUsage(runs, { now: NOW, limits: { claude: 4 } }).engines[0].warning).toBe("over");
    expect(computeUsage(runs, { now: NOW, limits: { claude: 10 } }).engines[0].warning).toBe("ok");
  });

  it("sorts warnings first and clamps days", () => {
    const r = computeUsage([run({ h: 1 }), run({ h: 1, engine: "agy", status: "error", output: "quota" })], { now: NOW, days: 500 });
    expect(r.days).toBe(90);
    expect(r.engines.map(e => e.engine)).toEqual(["agy", "claude"]);
  });
});

describe("usage formatting", () => {
  it("formats durations and rates", () => {
    expect(fmtLong(35_000)).toBe("35 sn");
    expect(fmtLong(252_000)).toBe("4 dk 12 sn");
    expect(fmtLong(3_900_000)).toBe("1 sa 5 dk");
    const b = { runs: 4, ok: 3, errors: 1, stopped: 0, running: 0, durationMs: 240_000, quotaHits: 0, tokens: 0, costUsd: 0, noData: 0 };
    expect(errorRate(b)).toBe("25%");
    expect(avgDur(b)).toBe("1 dk 0 sn");
    expect(errorRate({ ...b, ok: 0, errors: 0 })).toBe("—");
    expect(limitPct({ today: b, limit: 2 })).toBe(100);
    expect(limitPct({ today: b })).toBeNull();
  });
});

describe("tokens and cost", () => {
  it("marks estimates, incomplete sums and missing numbers", () => {
    expect(fmtSpend({ tokens: 0, costUsd: 0, noData: 3 })).toBe("—");
    expect(fmtSpend({ tokens: 12_345, costUsd: 0, noData: 0 })).toBe("12.345 token");
    expect(fmtSpend({ tokens: 12_345, costUsd: 1.5, noData: 1 })).toMatch(/^≥ 12\.345 token · ~\$?1,50/);
    expect(fmtSpend({ tokens: 5, costUsd: 0.0012, noData: 0 })).toContain("0,0012");
  });
  it("sums the runs of a task, skipping those without numbers", () => {
    expect(fmtRunUsage(undefined, undefined)).toBe("");
    expect(fmtRunUsage({ tokens: 100 }, undefined, { tokens: 50 })).toBe("150 token");
    expect(fmtRunUsage({ tokens: 100, partial: true })).toBe("≥ 100 token");
  });
  it("lists the total first, then used projects, others and unused projects", () => {
    const b = (tokens: number) => ({ runs: 1, ok: 1, errors: 0, stopped: 0, running: 0, durationMs: 0, quotaHits: 0, tokens, costUsd: 0, noData: 0 });
    const project = (name: string, budget?: object) => ({ name, path: "/" + name, git: true, ...(budget ? { budget } : {}) });
    const state = { projects: { a: project("a", { usd: 1 }), c: project("c") }, settings: {}, budgets: [{ project: "a", spent: { usd: 1, tokens: 5 }, limit: { usd: 1 }, over: true }] };
    const report = { projects: [{ project: "a", today: b(5), period: b(9) }, { project: null, today: b(1), period: b(2) }, { project: "constructor", today: b(0), period: b(3) }] };
    const rows = budgetRows(state as unknown as Parameters<typeof budgetRows>[0], report);
    expect(rows.map(r => [r.kind, r.name, r.today.tokens, r.period.tokens, r.over])).toEqual([
      ["all", "Tüm projeler", 6, 14, false], ["project", "a", 5, 9, true], ["other", "Projesiz çalışmalar", 1, 2, false],
      ["other", "constructor (kaldırılmış)", 0, 3, false], ["project", "c", 0, 0, false]
    ]);
    expect(rows[1]!.budget).toEqual({ usd: 1 });
  });
  it("lists a used archived project without a budget and drops an unused one", () => {
    const b = (tokens: number) => ({ runs: 1, ok: 1, errors: 0, stopped: 0, running: 0, durationMs: 0, quotaHits: 0, tokens, costUsd: 0, noData: 0 });
    const archived = (name: string) => ({ name, path: "/" + name, git: true, budget: { usd: 1 }, archivedAt: "2026-01-01T00:00:00Z" });
    const state = { projects: { b: archived("b"), c: archived("c") }, settings: {}, budgets: [] };
    const rows = budgetRows(state as unknown as Parameters<typeof budgetRows>[0], { projects: [{ project: "b", today: b(1), period: b(4) }] });
    expect(rows.map(r => [r.kind, r.name, r.today.tokens, r.period.tokens])).toEqual([["all", "Tüm projeler", 1, 4], ["other", "b (arşivde)", 1, 4]]);
    expect(rows[1]!.budget).toBeUndefined();
  });
});
