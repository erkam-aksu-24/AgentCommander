import { isArchived } from "../../../src/projects";
import { localeTag, t } from "../i18n";
import type { EngineUsage, UsageBucket, UsageReport } from "../../../src/usage";
import type { ApiState, Budget, RunUsage } from "../api/types";

/** "12.345" / "12,345". */
export const fmtTokens = (n: number): string => new Intl.NumberFormat(localeTag()).format(Math.round(n));

/** Estimated price; amounts under a cent keep four digits so they do not read as free. */
export const fmtUsd = (n: number): string =>
  new Intl.NumberFormat(localeTag(), { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.01 ? 4 : 2 }).format(n);

/** Tokens and cost of finished runs. "—" = no runs or no numbers from the engine; "≥" = some runs reported none. */
export function fmtSpend(b: Pick<UsageBucket, "tokens" | "costUsd" | "noData">): string {
  if (!b.tokens && !b.costUsd) return "—";
  return (b.noData ? "≥ " : "") + t("usage.tokens", { count: Math.round(b.tokens), n: fmtTokens(b.tokens) }) + (b.costUsd ? " · ~" + fmtUsd(b.costUsd) : "");
}

/** One run's use, or the sum of several; "" when nothing was reported. */
export function fmtRunUsage(...runs: (RunUsage | undefined)[]): string {
  const known = runs.filter(u => u !== undefined);
  const b = { tokens: 0, costUsd: 0, noData: known.some(u => u.partial) ? 1 : 0 };
  for (const u of known) { b.tokens += u.tokens; b.costUsd += u.costUsd ?? 0; }
  return b.tokens || b.costUsd ? fmtSpend(b) : "";
}

type Spent = Pick<UsageBucket, "tokens" | "costUsd" | "noData">;
/** all = everything together; project = can have a budget; other = runs without a project or of a removed or archived one. */
export interface BudgetRow { kind: "all" | "project" | "other"; name: string; today: Spent; period: Spent; budget?: Budget; over: boolean }

/** The rows of the budget table: the total first, then the projects by use, unused ones last. */
export function budgetRows(state: Pick<ApiState, "projects" | "settings" | "budgets">, report: Pick<UsageReport, "projects">): BudgetRow[] {
  const none: Spent = { tokens: 0, costUsd: 0, noData: 0 };
  const sum = (pick: "today" | "period") => report.projects.reduce<Spent>((a, p) => ({ tokens: a.tokens + p[pick].tokens, costUsd: a.costUsd + p[pick].costUsd, noData: a.noData + p[pick].noData }), none);
  const over = (project: string | null) => (state.budgets ?? []).some(b => b.over && b.project === project);
  const row = (name: string, u?: { today: Spent; period: Spent }): BudgetRow => {
    const p = state.projects[name]!;
    return { kind: "project", name, today: u?.today ?? none, period: u?.period ?? none, ...(p.budget ? { budget: p.budget } : {}), over: over(name) };
  };
  const active = (name: string | null): name is string => name !== null && Object.hasOwn(state.projects, name) && !isArchived(state.projects, name);
  const otherName = (name: string | null) => name === null ? t("usage.budget.noProject") : t(isArchived(state.projects, name) ? "usage.budget.archived" : "usage.budget.removed", { name });
  return [
    { kind: "all", name: t("usage.budget.all"), today: sum("today"), period: sum("period"), ...(state.settings.budget ? { budget: state.settings.budget } : {}), over: over(null) },
    ...report.projects.map((u): BudgetRow => active(u.project) ? row(u.project, u) : { kind: "other", name: otherName(u.project), today: u.today, period: u.period, over: false }),
    ...Object.keys(state.projects).filter(n => active(n) && !report.projects.some(u => u.project === n)).map(n => row(n))
  ];
}

/** "1 sa 5 dk", "4 dk 12 sn", "35 sn". */
export function fmtLong(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return t("usage.dur.hm", { h, m });
  if (m) return t("usage.dur.ms", { m, s: sec });
  return t("usage.dur.s", { s: sec });
}

/** Share of finished, not-stopped runs that failed, as "12%"; "—" with none finished. */
export function errorRate(b: UsageBucket): string {
  const done = b.ok + b.errors;
  return done ? Math.round((b.errors / done) * 100) + "%" : "—";
}

/** Average run time of the bucket ("—" without runs). */
export function avgDur(b: UsageBucket): string {
  return b.runs ? fmtLong(b.durationMs / b.runs) : "—";
}

/** Width in percent of today's runs against the limit, capped at 100; null without a limit. */
export function limitPct(u: Pick<EngineUsage, "today" | "limit">): number | null {
  if (!u.limit) return null;
  return Math.min(100, Math.round((u.today.runs / u.limit) * 100));
}

export const WARNING_LABEL: Record<EngineUsage["warning"], string> = {
  ok: t("usage.warning.ok"), near: t("usage.warning.near"), over: t("usage.warning.over"), quota: t("usage.warning.quota")
};

/** Short local time "14:05" for today, "3 Ara 14:05" otherwise. */
export function fmtWhen(iso: string, now = Date.now()): string {
  const d = new Date(iso), n = new Date(now);
  const hm = d.toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === n.toDateString() ? hm : d.toLocaleDateString(localeTag(), { day: "numeric", month: "short" }) + " " + hm;
}
