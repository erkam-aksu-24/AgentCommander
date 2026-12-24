/**
 * Daily budgets the user sets for everything (Settings.budget) and per project (Project.budget), in estimated USD and/or tokens.
 * A budget that is used up holds back what the dispatcher starts by itself: workers, automatic reviews and triage. Running jobs are
 * finished (stopping them would throw away what they already cost), and what the user starts (chat, plan, interview) still runs.
 * Runs whose engine reports nothing (Antigravity; Codex for the price) cannot be counted.
 */
import type { Budget } from "./store.js";
import type { Store } from "./db/api.js";

export interface Spend { usd: number; tokens: number }
export interface BudgetState {
  /** null = the budget for everything. */
  project: string | null;
  spent: Spend;
  limit: Budget;
  over: boolean;
}

export const BUDGET_MAX_USD = 100_000;
export const BUDGET_MAX_TOKENS = 1_000_000_000_000;

/** `{ usd, tokens }` as sent by the panel; 0, "" and null mean no limit. null = invalid. */
export function parseBudget(raw: unknown): Budget | null {
  if (raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const { usd, tokens } = raw as Record<string, unknown>;
  const value = (x: unknown, max: number): number | null => {
    if (x === undefined || x === null || x === "") return 0;
    const n = typeof x === "number" ? x : typeof x === "string" ? Number(x) : NaN;
    return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
  };
  const u = value(usd, BUDGET_MAX_USD), k = value(tokens, BUDGET_MAX_TOKENS);
  if (u === null || k === null) return null;
  const cents = Math.round(u * 100) / 100, whole = Math.floor(k);
  if ((u > 0 && !cents) || (k > 0 && !whole)) return null; // rounded away: would silently mean "no limit"
  return { ...(cents ? { usd: cents } : {}), ...(whole ? { tokens: whole } : {}) };
}

/** Start of the server's local day, as the run records store times. */
export function dayStart(now = Date.now()): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Today's use of every budget that is set. */
export function budgetStates(st: Pick<Store, "settings" | "projects" | "runs">, now = Date.now()): BudgetState[] {
  const all = st.settings.get().budget;
  const projects = Object.values(st.projects.all()).filter(p => p.budget);
  if (!all && !projects.length) return [];
  const spend = st.runs.spend(dayStart(now));
  const state = (project: string | null, limit: Budget): BudgetState => {
    const spent: Spend = { usd: 0, tokens: 0 };
    for (const s of spend) if (project === null || s.project === project) { spent.usd += s.usd; spent.tokens += s.tokens; }
    return { project, spent, limit, over: (!!limit.usd && spent.usd >= limit.usd) || (!!limit.tokens && spent.tokens >= limit.tokens) };
  };
  return [...(all ? [state(null, all)] : []), ...projects.map(p => state(p.name, p.budget!))];
}

/** True when a used-up budget covers work of this project. */
export const overBudget = (states: BudgetState[], project?: string): boolean =>
  states.some(s => s.over && (s.project === null || s.project === project));
