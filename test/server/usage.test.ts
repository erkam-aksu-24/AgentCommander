import { describe, expect, it } from "vitest";
import { computeUsage, engineOf, isQuotaError, LIMIT_WARN_RATIO, localDate, QUOTA_RE, QUOTA_RECENT_MS } from "../../src/usage.js";
import type { Run } from "../../src/store.js";

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime(); // local noon, so "today" is stable in any timezone
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3600_000;
let id = 0;
const run = (o: Partial<Run> & { at: number; dur?: number }): Run => {
  const { at, dur = 60_000, ...rest } = o;
  return { id: ++id, taskId: 1, agent: "w", model: "agy:m", startedAt: iso(at), endedAt: iso(at + dur), status: "ok", workdir: "", output: "", kind: "worker", ...rest };
};

describe("localDate / engineOf", () => {
  it("formats local dates with zero padding", () => {
    expect(localDate(new Date(2026, 0, 5, 3).getTime())).toBe("2026-01-05");
  });
  it("uses run.engine, then the model prefix, then agy", () => {
    expect(engineOf({ engine: "claude", model: "agy:x" })).toBe("claude");
    expect(engineOf({ model: "Codex:gpt-5" })).toBe("codex");
    expect(engineOf({ model: "gemini-4-neon" })).toBe("agy");
  });
});

describe("isQuotaError", () => {
  it("only counts failed runs and looks at the tail", () => {
    expect(isQuotaError({ status: "error", output: "429 Too Many Requests" })).toBe(true);
    expect(isQuotaError({ status: "ok", output: "429" })).toBe(false);
    expect(isQuotaError({ status: "error", output: "quota\n" + "x".repeat(4100) })).toBe(false);
    expect(QUOTA_RE.test("credit balance is too low")).toBe(true);
  });
});

describe("computeUsage", () => {
  it("returns requested engines even without runs", () => {
    const r = computeUsage([], { now: NOW, engines: ["agy", "claude"] });
    expect(r.engines.map(e => e.engine)).toEqual(["agy", "claude"]);
    expect(r.oldestRunAt).toBeUndefined();
    expect(r.days).toBe(7);
    expect(r.engines[0]!.daily).toHaveLength(7);
    expect(r.engines[0]!.warning).toBe("ok");
  });

  it("clamps days to 1..90", () => {
    expect(computeUsage([], { now: NOW, days: 0 }).days).toBe(1);
    expect(computeUsage([], { now: NOW, days: 1000 }).days).toBe(90);
  });

  it("buckets today vs the period and classifies statuses", () => {
    const runs = [
      run({ at: NOW - H, engine: "claude" }),
      run({ at: NOW - 2 * H, engine: "claude", status: "error", output: "SyntaxError" }),
      run({ at: NOW - 3 * H, engine: "claude", status: "error", stopped: true }),
      run({ at: NOW - 4 * H, engine: "claude", status: "running", endedAt: undefined }),
      run({ at: NOW - 2 * 24 * H, engine: "claude", kind: "review" }),
      run({ at: NOW - 30 * 24 * H, engine: "claude" }) // outside the period
    ];
    const u = computeUsage(runs, { now: NOW }).engines.find(e => e.engine === "claude")!;
    expect(u.today).toMatchObject({ runs: 4, ok: 1, errors: 1, stopped: 1, running: 1 });
    expect(u.period.runs).toBe(5);
    expect(u.workerRuns).toBe(4);
    expect(u.managerRuns).toBe(1);
    expect(u.today.durationMs).toBe(60_000 * 3 + 4 * H); // the running run counts up to now
    expect(u.daily.at(-1)).toMatchObject({ runs: 4, errors: 1 });
    expect(u.lastError?.text).toBe("SyntaxError");
    expect(computeUsage(runs, { now: NOW }).oldestRunAt).toBe(runs[5]!.startedAt);
  });

  it("flags a recent quota error until a later run succeeds", () => {
    const bad = run({ at: NOW - 2 * H, engine: "agy", status: "error", output: "line\nError 429 rate limit\nlast line" });
    const u1 = computeUsage([bad], { now: NOW }).engines[0]!;
    expect(u1.warning).toBe("quota");
    expect(u1.today.quotaHits).toBe(1);
    expect(u1.lastError?.text).toBe("Error 429 rate limit");
    expect(u1.warningText).toMatch(/kota/);
    const u2 = computeUsage([bad, run({ at: NOW - H, engine: "agy" })], { now: NOW }).engines[0]!;
    expect(u2.warning).toBe("ok");
  });

  it("forgets a quota error older than QUOTA_RECENT_MS", () => {
    const old = run({ at: NOW - QUOTA_RECENT_MS - H, engine: "agy", status: "error", output: "429" });
    expect(computeUsage([old], { now: NOW }).engines[0]!.warning).toBe("ok");
  });

  it("warns near and over the daily limit", () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => run({ at: NOW - (i + 1) * 60_000, engine: "agy" }));
    const near = computeUsage(mk(Math.ceil(10 * LIMIT_WARN_RATIO)), { now: NOW, limits: { agy: 10 } }).engines[0]!;
    expect(near.warning).toBe("near");
    expect(near.limit).toBe(10);
    expect(computeUsage(mk(10), { now: NOW, limits: { agy: 10 } }).engines[0]!.warning).toBe("over");
    expect(computeUsage(mk(3), { now: NOW, limits: { agy: 10 } }).engines[0]!.warning).toBe("ok");
    expect(computeUsage(mk(10), { now: NOW, limits: { agy: 0 } }).engines[0]!.limit).toBeUndefined();
  });

  it("sorts warnings first, then by run count", () => {
    const runs = [
      run({ at: NOW - H, engine: "a" }), run({ at: NOW - H, engine: "a" }),
      run({ at: NOW - H, engine: "b" }),
      run({ at: NOW - H, engine: "c", status: "error", output: "429" })
    ];
    expect(computeUsage(runs, { now: NOW }).engines.map(e => e.engine)).toEqual(["c", "a", "b"]);
  });

  it("skips records with an invalid start time", () => {
    const r = computeUsage([run({ at: NOW, startedAt: "garbage" })], { now: NOW });
    expect(r.engines).toEqual([]);
  });
});
