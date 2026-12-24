import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVisibleInterval } from "../hooks/useVisibleInterval";
import { useToast } from "../components/Toast";
import { t } from "../i18n";
import { postJson } from "./client";
import type { ApiState } from "./types";

/** Parsed JSON body of a successful POST; callers that read a field name its type through `act<T>`. */
export type ActData = Record<string, unknown>;

type AppApi = {
  state: ApiState | null;
  latencyMs: number | null;
  connected: boolean;
  refresh(): Promise<void>;
  act<T = ActData>(path: string, body: unknown, opts?: { quiet?: boolean }): Promise<T | null>;
};

const AppContext = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp must be used inside AppStateProvider");
  return v;
}

const POLL_MS = 1500;

export function AppStateProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [state, setState] = useState<ApiState | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [connected, setConnected] = useState(true);
  const inflight = useRef<Promise<void> | null>(null);
  const failures = useRef(0);

  // State is only set once the request settles (a promise callback), never synchronously in the caller's effect.
  const load = useCallback((): Promise<void> => {
    const t0 = performance.now();
    return fetch("/api/state?panel=1", { signal: AbortSignal.timeout(5000) })
      .then(r => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json() as Promise<ApiState>;
      })
      .then(s => {
        setState(s);
        setLatencyMs(Math.round(performance.now() - t0));
        failures.current = 0;
        setConnected(true);
      }, () => {
        setLatencyMs(null);
        // One missed poll is noise (slow request, server restart); two in a row is an outage.
        if (++failures.current >= 2) setConnected(false);
      });
  }, []);

  // Requests never overlap: a caller waits for the one in flight, then runs its own.
  const refresh = useCallback(async () => {
    while (inflight.current) await inflight.current;
    inflight.current = load();
    try { await inflight.current; } finally { inflight.current = null; }
  }, [load]);

  // Polling pauses while the tab is hidden and refreshes the moment it is visible again.
  useVisibleInterval(() => { if (!inflight.current) void refresh(); }, POLL_MS);

  useEffect(() => {
    void refresh();
    const bye = () => navigator.sendBeacon("/api/viewer/bye", new Blob(["{}"], { type: "application/json" }));
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [refresh]);

  const act = useCallback(async <T = ActData,>(path: string, body: unknown, opts?: { quiet?: boolean }): Promise<T | null> => {
    const r = await postJson(path, body);
    if (!r.ok) { toast(r.error, { tone: "error", detail: r.detail }); return null; }
    await refresh();
    if (!opts?.quiet) toast(t("common.saved"));
    return r.data as T;
  }, [refresh, toast]);

  const value = useMemo(() => ({ state, latencyMs, connected, refresh, act }), [state, latencyMs, connected, refresh, act]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
