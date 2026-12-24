import { describe, expect, it } from "vitest";
import { claudeJsonUsage, claudeResultUsage, codexUsage, opencodeStepParts, toUsage } from "../../src/engines/usage.js";
import { createClaudeStream } from "../../src/engines/claude-stream.js";

const line = (o: unknown) => Buffer.from(JSON.stringify(o) + "\n");
const msg = (id: string, input: number, output: number) => ({ type: "assistant", message: { id, content: [{ type: "text", text: "x" }], usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 100, cache_creation_input_tokens: 10 } } });

describe("claude usage", () => {
  const result = {
    type: "result", result: "ok", total_cost_usd: 0.42, usage: { input_tokens: 1, output_tokens: 1 },
    modelUsage: { a: { inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 900, cacheCreationInputTokens: 30 }, b: { inputTokens: 10, outputTokens: 5 } }
  };
  it("adds up all models (subagents too) and leaves cache reads out of the token count", () => {
    expect(claudeResultUsage(result)).toEqual({ tokens: 195, input: 110, output: 55, cacheRead: 900, cacheWrite: 30, costUsd: 0.42 });
  });
  it("falls back to `usage`, and reports nothing rather than zero", () => {
    expect(claudeResultUsage({ usage: { input_tokens: 3, output_tokens: 4 } })).toMatchObject({ tokens: 7 });
    for (const x of [null, "x", {}, { usage: null, total_cost_usd: "1" }, { modelUsage: {}, total_cost_usd: 0 }]) expect(claudeResultUsage(x)).toBeUndefined();
  });
  it("reads the JSON output of an interview", () => {
    expect(claudeJsonUsage(JSON.stringify(result))?.costUsd).toBe(0.42);
    expect(claudeJsonUsage(JSON.stringify([{ type: "system" }, result]))?.tokens).toBe(195);
    expect(claudeJsonUsage("not json")).toBeUndefined();
  });
  it("stream: counts a message once, marks a cut-off run, and prefers the last non-zero result", () => {
    const s = createClaudeStream();
    expect(s.usage()).toBeUndefined();
    s.stdout(line(msg("m1", 5, 1))); s.stdout(line(msg("m1", 5, 7))); s.stdout(line(msg("m2", 20, 3)));
    expect(s.usage()).toEqual({ tokens: 5 + 7 + 10 + 20 + 3 + 10, input: 25, output: 10, cacheRead: 200, cacheWrite: 20, partial: true });
    s.stdout(line(result));
    expect(s.usage()).toMatchObject({ tokens: 195, costUsd: 0.42 });
    expect(s.usage()).not.toHaveProperty("partial");
    s.stdout(line({ type: "result", subtype: "error_during_execution", is_error: true, total_cost_usd: 0, usage: { input_tokens: 0 } }));
    expect(s.usage()?.costUsd).toBe(0.42);
  });
});

describe("other engines", () => {
  it("opencode: reads a step's tokens and price", () => {
    const parts = opencodeStepParts({ type: "step_finish", part: { cost: 0.01, tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 7, write: 1 } } } });
    expect(toUsage(parts)).toEqual({ tokens: 18, input: 10, output: 7, cacheRead: 7, cacheWrite: 1, costUsd: 0.01 });
    expect(toUsage(opencodeStepParts({ type: "step_finish", part: { cost: 0, tokens: {} } }))).toBeUndefined();
    expect(toUsage(opencodeStepParts({ type: "step_finish" }))).toBeUndefined();
  });
  it("codex: reads the closing number with any thousands separator", () => {
    for (const n of ["12,345", "12.345", "12 345", "12\u00a0345", "12345"]) expect(codexUsage(`done\ntokens used\n${n}\n`)).toEqual({ tokens: 12345 });
    expect(codexUsage("\x1b[2mtokens used\x1b[0m\r\n1,000\r\nfinal message")).toEqual({ tokens: 1000 });
    expect(codexUsage("tokens used\n5\n…\ntokens used\n70")).toEqual({ tokens: 70 });
    for (const x of ["", "tokens used", "tokens used\nabc", "the tokens used\n12"]) expect(codexUsage(x)).toBeUndefined();
  });
});
