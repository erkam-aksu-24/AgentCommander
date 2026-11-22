import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "../components/Toast";
import { postJson } from "./client";
import type { ApiState } from "./types";

type AppApi = {
  state: ApiState | null;
  latencyMs: number | null;
  connected: boolean;
  refresh(): Promise<void>;
  act(path: string, body: unknown, opts?: { quiet?: boolean }): Promise<any | null>;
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

  const load = useCallback(async () => {
    const t0 = performance.now();
    try {
      const r = await fetch("/api/state?panel=1", { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const s = (await r.json()) as ApiState;
      setState(s);
      setLatencyMs(Math.round(performance.now() - t0));
      setConnected(true);
    } catch {
      setLatencyMs(null);
      setConnected(false);
    }
  }, []);

  // Requests never overlap: a caller waits for the one in flight, then runs its own.
  const refresh = useCallback(async () => {
    while (inflight.current) await inflight.current;
    inflight.current = load();
    try { await inflight.current; } finally { inflight.current = null; }
  }, [load]);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => { if (!inflight.current) void refresh(); }, POLL_MS);
    const bye = () => navigator.sendBeacon("/api/viewer/bye", new Blob(["{}"], { type: "application/json" }));
    window.addEventListener("pagehide", bye);
    return () => { clearInterval(id); window.removeEventListener("pagehide", bye); };
  }, [refresh]);

  const act = useCallback(async (path: string, body: unknown, opts?: { quiet?: boolean }) => {
    const r = await postJson(path, body);
    if (!r.ok) { alert(r.error); return null; }
    await refresh();
    if (!opts?.quiet) toast("Kaydedildi");
    return r.data;
  }, [refresh, toast]);

  return <AppContext.Provider value={{ state, latencyMs, connected, refresh, act }}>{children}</AppContext.Provider>;
}
