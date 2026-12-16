import { localeTag, t } from "../i18n";
import type { EngineUsage, UsageBucket } from "../../../src/usage";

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
