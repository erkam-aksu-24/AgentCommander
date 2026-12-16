import { useCallback, useEffect, useState } from "react";
import { useVisibleInterval } from "../hooks/useVisibleInterval";
import { friendlyError } from "../lib/errors";
import type { UsageReport } from "../../../src/usage";

const REFRESH_MS = 15_000;

/** GET /api/usage for the last `days` days, refreshed every 15 s. */
export function useUsage(days: number) {
  const [report, setReport] = useState<UsageReport | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/usage?days=" + days);
      if (!r.ok) throw new Error("HTTP " + r.status);
      setReport(await r.json() as UsageReport);
      setError("");
    } catch (e) {
      setError(friendlyError(e).message);
    }
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  useVisibleInterval(() => void load(), REFRESH_MS);
  return { report, error, reload: load };
}

/** Engines whose usage today is not "ok" (near the limit, over it, or hitting quota errors). */
export const usageWarnings = (r: UsageReport | null): number => (r ? r.engines.filter(e => e.warning !== "ok").length : 0);
