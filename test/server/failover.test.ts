import { beforeEach, describe, expect, it } from "vitest";
import { applyFailover, classifyFailure, clearExhausted, COOLDOWN_MS, exhausted, failKindLabel, fallbackSlot, keyOf, markExhausted, planFailover, resetCooldowns, routeTask } from "../../src/failover.js";
import { CLAUDE_MODELS } from "../../src/engines/claude.js";
import { defaultSettings } from "../../src/store.js";

const ids = ["gemini-4-hydrogen-low", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-high", "gemini-4-neon-high", "gemini-4-neon-xhigh"];
const ocIds = ["anthropic/claude-sonnet-4-5", "openai/gpt-5.5"];
const known = { agy: ids.map(id => ({ id, name: id })), claude: CLAUDE_MODELS, codex: [], opencode: ocIds.map(id => ({ id, name: id })) };
const settings = defaultSettings();
const t0 = 1_000_000;

beforeEach(() => resetCooldowns());

describe("classifyFailure", () => {
  it.each([
    ["Error: 429 Too Many Requests", "quota"],
    ["You've hit your usage limit", "quota"],
    ["RESOURCE_EXHAUSTED: quota exceeded", "quota"],
    ["Credit balance is too low", "quota"],
    ["Not logged in · Please run /login", "auth"],
    ["401 Unauthorized: invalid api key", "auth"],
    ["authentication failed", "auth"],
    ["TypeError: cannot read properties of undefined", null],
    ["", null]
  ])("%s -> %s", (out, kind) => {
    expect(classifyFailure(out)).toBe(kind);
  });

  it("only looks at the tail of the output", () => {
    expect(classifyFailure("implemented 429 retry handling\n" + "x".repeat(4000) + "\nbuild failed")).toBeNull();
    expect(classifyFailure("x".repeat(4000) + "\n429 rate limit")).toBe("quota");
  });

  it("quota wins over auth when both match", () => {
    expect(classifyFailure("401 unauthorized then 429")).toBe("quota");
  });
});

describe("cooldowns", () => {
  const slot = { engine: "agy", model: "gemini-4-neon-high" };

  it("marks and expires after COOLDOWN_MS", () => {
    expect(exhausted(slot, t0)).toBeNull();
    markExhausted(slot, "quota", t0);
    expect(exhausted(slot, t0 + 1)).toBe("quota");
    expect(exhausted(slot, t0 + COOLDOWN_MS - 1)).toBe("quota");
    expect(exhausted(slot, t0 + COOLDOWN_MS)).toBeNull();
  });

  it("is shared per quota key, not per model", () => {
    markExhausted(slot, "auth", t0);
    expect(exhausted({ engine: "agy", model: "gemini-4-hydrogen-low" }, t0)).toBe("auth");
    expect(exhausted({ engine: "claude", model: "sonnet-high" }, t0)).toBeNull();
  });

  it("clearExhausted removes the cooldown", () => {
    markExhausted(slot, "quota", t0);
    clearExhausted(slot);
    expect(exhausted(slot, t0)).toBeNull();
  });

  it("OpenCode quota is per provider", () => {
    expect(keyOf({ engine: "opencode", model: "anthropic/claude-sonnet-4-5#high" })).toBe("opencode:anthropic");
    markExhausted({ engine: "opencode", model: "anthropic/claude-sonnet-4-5" }, "quota", t0);
    expect(exhausted({ engine: "opencode", model: "openai/gpt-5.5" }, t0)).toBeNull();
    expect(exhausted({ engine: "opencode", model: "anthropic/other" }, t0)).toBe("quota");
  });

  it("labels are Turkish", () => {
    expect(failKindLabel("quota")).toMatch(/kota/);
    expect(failKindLabel("auth")).toMatch(/giriş/);
  });
});

describe("planFailover / routeTask", () => {
  const primary = () => routeTask({ level: 3 }, settings, known, t0);

  it("level 3 starts on agy and moves to the claude fallback after a quota failure", () => {
    const p = primary();
    expect(p.engine).toBe("agy");
    expect(planFailover(p, "...\nError: 429 rate limit exceeded", settings, known, t0)).toEqual({ kind: "quota", next: { engine: "claude", model: "sonnet-medium" } });
    const next = routeTask({ level: 3 }, settings, known, t0 + 1000);
    expect(next).toMatchObject({ engine: "claude", model: "sonnet-medium", fallbackFrom: "agy" });
    expect(next.why).toContain("yedeği");
    // other agy levels follow while the cooldown lasts
    expect(routeTask({ level: 1 }, settings, known, t0 + 1000).engine).toBe("claude");
  });

  it("does not ping-pong: a failing fallback blocks the task, and with both exhausted the primary is retried", () => {
    planFailover(primary(), "429", settings, known, t0);
    const next = routeTask({ level: 3 }, settings, known, t0 + 1000);
    expect(planFailover(next, "usage limit reached", settings, known, t0 + 2000)).toBeNull();
    expect(routeTask({ level: 3 }, settings, known, t0 + 3000).engine).toBe("agy");
  });

  it("returns to the primary after the cooldown", () => {
    planFailover(primary(), "429", settings, known, t0);
    expect(routeTask({ level: 3 }, settings, known, t0 + COOLDOWN_MS + 1).engine).toBe("agy");
  });

  it("ordinary errors stay blocked and start no cooldown", () => {
    expect(planFailover(primary(), "SyntaxError: Unexpected token", settings, known, t0)).toBeNull();
    expect(routeTask({ level: 3 }, settings, known, t0).engine).toBe("agy");
  });

  it("no failover when the fallback is off, on the same account, or unknown", () => {
    const p = primary();
    const off = { ...settings, fallback: { ...settings.fallback, "3": null } };
    expect(planFailover(p, "429", off, known, t0)).toBeNull();
    resetCooldowns();
    const same = { ...settings, fallback: { ...settings.fallback, "3": { engine: "agy", model: "gemini-4-neon-high" } } };
    expect(planFailover(p, "429", same, known, t0)).toBeNull();
    resetCooldowns();
    const bogus = { ...settings, fallback: { ...settings.fallback, "3": { engine: "claude", model: "nope" } } };
    expect(planFailover(p, "429", bogus, known, t0)).toBeNull();
    expect(applyFailover(p, bogus, known, t0).engine).toBe("agy");
  });

  it("fallbackSlot ignores a level without fallback", () => {
    expect(fallbackSlot({ engine: "agy", model: "x", level: 3, why: "" }, { ...settings, fallback: {} }, known)).toBeNull();
  });

  it("a failure even without a fallback still cools the engine for other levels", () => {
    const off = { ...settings, fallback: { ...settings.fallback, "3": null } };
    planFailover(primary(), "429", off, known, t0);
    expect(exhausted({ engine: "agy", model: "gemini-4-neon-high" }, t0 + 1)).toBe("quota");
    expect(routeTask({ level: 1 }, settings, known, t0 + 1).engine).toBe("claude");
  });
});
