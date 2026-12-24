/**
 * Per-engine usage summary for the panel's "Kullanım" view, computed from the run records.
 *
 * Assumptions (first version):
 *  - Tokens and cost come from what each engine reports for a run (engines/usage.ts): Claude and OpenCode both, Codex one token number,
 *    Antigravity nothing. `noData` counts the finished runs without such numbers, so a sum is never read as complete when it is not.
 *  - The cost is the engine's estimate at API prices, not a bill; with a subscription nothing is billed per token.
 *  - The store keeps only the newest runs (see SQL_KEEP in db/sql/store.ts), so very old days may be incomplete; `oldestRunAt` says how far back the data goes.
 *  - A run counts toward the engine in `run.engine`; old records without it fall back to the "<engine>:<model>" prefix of `run.model`, else "agy"
 *    (same rule as the panel's engineLabel: worker runs from before engines were recorded ran on Antigravity).
 *  - A quota hit is a failed run whose output matches QUOTA_RE (429, rate limit, usage limit, quota, credits...). The text check is a guess, not a signal from the CLI.
 *  - Days are the server's local calendar days.
 *  - The daily limit (settings.usageLimits) is the user's own soft cap in runs per day, not the provider's real quota.
 */
import type { Engine, Run } from "./store.js";
import { t } from "./i18n/index.js";

export const QUOTA_RE = /\b429\b|rate[ _-]?limit|usage limit|quota|resource[_ ]exhausted|too many requests|out of credits|insufficient (?:credits|balance)|credit balance/i;

/** Share of the daily limit at which the panel starts warning. */
export const LIMIT_WARN_RATIO = 0.8;
/** A quota error newer than this keeps the engine in the "quota" state. */
export const QUOTA_RECENT_MS = 6 * 3600_000;

export interface UsageBucket {
  runs: number; ok: number; errors: number; stopped: number; running: number;
  /** Sum of run durations (running runs count up to now). */
  durationMs: number;
  quotaHits: number;
  tokens: number;
  /** Estimated USD at API prices. */
  costUsd: number;
  /** Finished runs that reported no token numbers. */
  noData: number;
}

/** Tokens and cost of one project (null = runs without a project). */
export interface ProjectUsage { project: string | null; today: UsageBucket; period: UsageBucket }

export interface EngineUsage {
  engine: Engine;
  today: UsageBucket;
  period: UsageBucket;
  /** Worker runs vs. manager runs (plan, review, chat, triage, interview) in the period. */
  workerRuns: number; managerRuns: number;
  /** One entry per day of the period, oldest first: date "YYYY-MM-DD", runs and errors. */
  daily: { date: string; runs: number; errors: number }[];
  lastRunAt?: string;
  lastError?: { at: string; text: string };
  lastQuotaAt?: string;
  limit?: number;
  /** ok: nothing to note. near: today's runs reached LIMIT_WARN_RATIO of the limit. over: limit reached. quota: a recent run failed on a quota / rate limit. */
  warning: "ok" | "near" | "over" | "quota";
  warningText?: string;
}

export interface UsageReport {
  days: number; generatedAt: string;
  oldestRunAt?: string;
  engines: EngineUsage[];
  /** Projects with runs in the period, the most used first. */
  projects: ProjectUsage[];
}

const emptyBucket = (): UsageBucket => ({ runs: 0, ok: 0, errors: 0, stopped: 0, running: 0, durationMs: 0, quotaHits: 0, tokens: 0, costUsd: 0, noData: 0 });

/** Local calendar date "YYYY-MM-DD" of a timestamp. */
export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Engine of a run record (see the assumptions above). */
export function engineOf(r: Pick<Run, "engine" | "model">): Engine {
  if (r.engine) return r.engine;
  const m = /^([a-z0-9_-]+):/i.exec(r.model);
  return m ? m[1].toLowerCase() : "agy";
}

export const isQuotaError = (r: Pick<Run, "status" | "output">): boolean => r.status === "error" && QUOTA_RE.test(r.output.slice(-4000));

function add(b: UsageBucket, r: Run, dur: number, quota: boolean) {
  b.runs++;
  b.durationMs += dur;
  if (r.status === "running") b.running++;
  else if (r.stopped) b.stopped++;
  else if (r.status === "ok") b.ok++;
  else b.errors++;
  if (quota) b.quotaHits++;
  if (r.usage) { b.tokens += r.usage.tokens; b.costUsd += r.usage.costUsd ?? 0; }
  else if (r.status !== "running") b.noData++;
}

/** Last meaningful line of a failed run's output, for the panel. */
function errorLine(out: string): string {
  const lines = out.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const hit = [...lines].reverse().find(l => QUOTA_RE.test(l)) ?? lines.at(-1) ?? "";
  return hit.slice(0, 240);
}

/**
 * Summarises `runs` per engine for today and the last `days` local days (today included).
 * `engines` lists engines to show even without runs; `limits` are daily run caps per engine.
 */
export function computeUsage(
  runs: Run[], opts: { now?: number; days?: number; engines?: Engine[]; limits?: Record<string, number> } = {}
): UsageReport {
  const now = opts.now ?? Date.now();
  const days = Math.min(90, Math.max(1, Math.floor(opts.days ?? 7)));
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    dates.push(localDate(d.getTime()));
  }
  const today = dates[dates.length - 1];
  const inPeriod = new Set(dates);
  const limits = opts.limits ?? {};

  const map = new Map<Engine, EngineUsage>();
  const get = (e: Engine): EngineUsage => {
    let u = map.get(e);
    if (!u) {
      u = {
        engine: e, today: emptyBucket(), period: emptyBucket(), workerRuns: 0, managerRuns: 0,
        daily: dates.map(date => ({ date, runs: 0, errors: 0 })), warning: "ok"
      };
      map.set(e, u);
    }
    return u;
  };
  for (const e of opts.engines ?? []) get(e);

  const projects = new Map<string | null, ProjectUsage>();
  let oldest: number | undefined;
  for (const r of runs) {
    const start = Date.parse(r.startedAt);
    if (!Number.isFinite(start)) continue;
    if (oldest === undefined || start < oldest) oldest = start;
    const date = localDate(start);
    if (!inPeriod.has(date)) continue;
    const u = get(engineOf(r));
    const end = r.endedAt ? Date.parse(r.endedAt) : r.status === "running" ? now : start;
    const dur = Number.isFinite(end) ? Math.max(0, end - start) : 0;
    const quota = isQuotaError(r);
    add(u.period, r, dur, quota);
    if (date === today) add(u.today, r, dur, quota);
    const name = r.project ?? null;
    let pu = projects.get(name);
    if (!pu) projects.set(name, pu = { project: name, today: emptyBucket(), period: emptyBucket() });
    add(pu.period, r, dur, quota);
    if (date === today) add(pu.today, r, dur, quota);
    if ((r.kind ?? "worker") === "worker") u.workerRuns++; else u.managerRuns++;
    const day = u.daily.find(d => d.date === date);
    if (day) { day.runs++; if (r.status === "error" && !r.stopped) day.errors++; }
    if (!u.lastRunAt || r.startedAt > u.lastRunAt) u.lastRunAt = r.startedAt;
    if (r.status === "error" && !r.stopped) {
      const at = r.endedAt ?? r.startedAt;
      if (!u.lastError || at > u.lastError.at) u.lastError = { at, text: errorLine(r.output) };
      if (quota && (!u.lastQuotaAt || at > u.lastQuotaAt)) u.lastQuotaAt = at;
    }
  }

  for (const u of map.values()) {
    const lim = limits[u.engine];
    if (typeof lim === "number" && lim > 0) u.limit = lim;
    // A quota error only counts while no later run of the engine has succeeded.
    const quotaAt = u.lastQuotaAt ? Date.parse(u.lastQuotaAt) : NaN;
    const okAfter = runs.some(r => engineOf(r) === u.engine && r.status === "ok" && Date.parse(r.endedAt ?? r.startedAt) > quotaAt);
    if (Number.isFinite(quotaAt) && now - quotaAt < QUOTA_RECENT_MS && !okAfter) {
      u.warning = "quota";
      u.warningText = t("http.usage.quotaHit");
    } else if (u.limit && u.today.runs >= u.limit) {
      u.warning = "over";
      u.warningText = t("http.usage.limitReached", { runs: u.today.runs, limit: u.limit });
    } else if (u.limit && u.today.runs >= Math.ceil(u.limit * LIMIT_WARN_RATIO)) {
      u.warning = "near";
      u.warningText = t("http.usage.limitNear", { runs: u.today.runs, limit: u.limit });
    }
  }

  const order = { quota: 0, over: 1, near: 2, ok: 3 } as const;
  const engines = [...map.values()].sort((a, b) => order[a.warning] - order[b.warning] || b.period.runs - a.period.runs || a.engine.localeCompare(b.engine));
  return { days, generatedAt: new Date(now).toISOString(), ...(oldest !== undefined ? { oldestRunAt: new Date(oldest).toISOString() } : {}), engines, projects: [...projects.values()].sort((a, b) => b.period.costUsd - a.period.costUsd || b.period.tokens - a.period.tokens || b.period.runs - a.period.runs) };
}
