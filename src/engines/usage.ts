/**
 * Token use and cost as far as the engine CLIs report them:
 *  - Claude: the `result` event carries running totals per model (subagents included) and an estimated price.
 *  - OpenCode: every `step_finish` event carries that step's tokens and price.
 *  - Codex: `codex exec` prints one blended number ("tokens used") at the end; no price.
 *  - Antigravity reports nothing.
 */
import type { RunUsage } from "../store.js";
import { isRecord } from "./steps.js";

const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);

interface Parts { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; costUsd?: number; partial?: boolean }

/** undefined when there is nothing to report: a missing number must not look like a free run. */
export function toUsage(p: Parts): RunUsage | undefined {
  const input = num(p.input), output = num(p.output), cacheRead = num(p.cacheRead), cacheWrite = num(p.cacheWrite), costUsd = num(p.costUsd);
  const tokens = input + cacheWrite + output;
  if (!tokens && !cacheRead && !costUsd) return undefined;
  return { tokens, input, output, cacheRead, cacheWrite, ...(costUsd ? { costUsd } : {}), ...(p.partial ? { partial: true } : {}) };
}

const claudeParts = (u: Record<string, unknown>): Required<Pick<Parts, "input" | "output" | "cacheRead" | "cacheWrite">> => ({
  input: num(u.input_tokens), output: num(u.output_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens)
});

/** Usage of a Claude `result` event (stream-json) or of the single object of `--output-format json`. */
export function claudeResultUsage(ev: unknown): RunUsage | undefined {
  if (!isRecord(ev)) return undefined;
  const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  // modelUsage covers subagents too; `usage` is only the main loop
  const models = isRecord(ev.modelUsage) ? Object.values(ev.modelUsage).filter(isRecord) : [];
  for (const m of models) {
    sum.input += num(m.inputTokens); sum.output += num(m.outputTokens);
    sum.cacheRead += num(m.cacheReadInputTokens); sum.cacheWrite += num(m.cacheCreationInputTokens);
  }
  const parts = models.length || !isRecord(ev.usage) ? sum : claudeParts(ev.usage);
  return toUsage({ ...parts, costUsd: num(ev.total_cost_usd) });
}

/** Adds up what the single messages reported, for a run that ended (stopped, crashed) before its result event. */
export function createClaudeMessageUsage() {
  const byId = new Map<string, ReturnType<typeof claudeParts>>();
  return {
    /** The same message is reported once per content block, with the same id. */
    add(message: unknown) {
      if (isRecord(message) && typeof message.id === "string" && isRecord(message.usage)) byId.set(message.id, claudeParts(message.usage));
    },
    total(): RunUsage | undefined {
      const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      for (const p of byId.values()) for (const k of ["input", "output", "cacheRead", "cacheWrite"] as const) sum[k] += p[k];
      return toUsage({ ...sum, partial: true });
    }
  };
}

/** The last result object in the output of `claude --output-format json`. */
export function claudeJsonUsage(stdout: string): RunUsage | undefined {
  let v: unknown;
  try { v = JSON.parse(stdout); } catch { return undefined; }
  return claudeResultUsage(Array.isArray(v) ? v.filter(x => isRecord(x) && x.type === "result").at(-1) : v);
}

/** Tokens and price of one OpenCode `step_finish` event. */
export function opencodeStepParts(ev: Record<string, unknown>): Parts {
  const part = isRecord(ev.part) ? ev.part : ev;
  const tk = isRecord(part.tokens) ? part.tokens : {};
  const cache = isRecord(tk.cache) ? tk.cache : {};
  return { input: num(tk.input), output: num(tk.output) + num(tk.reasoning), cacheRead: num(cache.read), cacheWrite: num(cache.write), costUsd: num(part.cost) };
}

/** `codex exec` ends with "tokens used" and, on the next line, the number with the separators of the system's language. */
export function codexUsage(output: string): RunUsage | undefined {
  // eslint-disable-next-line no-control-regex -- terminal colour codes
  const text = output.replace(/\x1b\[[0-9;]*m/g, "");
  const last = [...text.matchAll(/^tokens used:?[ \t]*\r?\n?[ \t]*(\d[\d.,'\u2019\u00a0\u202f ]*)$/gim)].at(-1);
  const tokens = last ? Number(last[1]!.replace(/\D/g, "")) : 0;
  return tokens > 0 && Number.isSafeInteger(tokens) ? { tokens } : undefined;
}
