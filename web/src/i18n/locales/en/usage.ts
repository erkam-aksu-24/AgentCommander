import type { Shape } from "../../core";
import type tr from "../tr/usage";

/** English messages for usage. */
export default {
  dur: { hm: "{h} h {m} min", ms: "{m} min {s} s", s: "{s} s" },
  warning: { ok: "Normal", near: "Near limit", over: "Limit reached", quota: "Quota error" },
  sparkTitle: "{date}: {runs} runs, {errors} errors",
  limit: {
    title: "A daily run limit you set yourself. It is not the provider's real quota.",
    label: "Daily limit (empty = no limit)",
    placeholder: "Empty = no limit",
    save: "Save",
  },
  runsCount: { one: "{count} run", other: "{count} runs" },
  stat: { today: "Today", day: "Day", period: "Period", total: "Total", avg: "Avg.", errors: "Errors", quotaHits: "Quota errors", tokens: "Tokens", cost: "Cost" },
  tokens: { one: "{n} token", other: "{n} tokens" },
  budget: {
    title: "Projects and daily budget",
    project: "Project",
    all: "All projects",
    noProject: "Runs without a project",
    removed: "{name} (removed)",
    archived: "{name} (archived)",
    daily: "Daily budget",
    usd: "Daily budget ($)",
    tokens: "Daily budget (tokens)",
    none: "No limit",
    over: "Used up",
    hint: "When a budget is used up, no new tasks, automatic reviews or triage are started; running jobs finish, so the limit can be exceeded a little. What you start yourself (chat, plan, discovery) still runs. Resets at midnight.",
  },
  todayOfLimit: "Today {runs}/{limit}",
  meta: {
    workers: "Workers {worker} · Manager agent {manager}",
    stopped: "Stopped {n}",
    running: "Running {n}",
    lastRun: "Last run {when}",
    noData: { one: "{count} run without token data", other: "{count} runs without token data" },
    noRuns: "No runs yet",
  },
  lastError: "Last error {when}: {text}",
  noOutput: "(no output)",
  periodLabel: "Period",
  days: { one: "{count} day", other: "{count} days" },
  info: "The daily limit field here is a local warning threshold you set yourself; it is not the provider's real billing or API quota. Numbers are computed from recorded runs. Tokens and cost are what the engine reports: Claude and OpenCode report both, Codex only a token number, Antigravity neither. The cost is an estimate at API prices, not a bill; with a subscription you do not pay per token. A quota warning comes from failed runs whose output contains phrases such as 429, \"rate limit\" or \"quota\".",
  oldest: " Oldest record: {when}.",
  loadFailed: "Could not load usage data: {error}",
  loading: "Loading…",
} satisfies Shape<typeof tr>;
