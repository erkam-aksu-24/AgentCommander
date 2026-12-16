import { visibleInterval } from "../../hooks/useVisibleInterval";
import { friendlyError } from "../../lib/errors";
import { useCallback, useEffect, useRef, useState } from "react";

export type DevDetect = { ok: boolean; reason?: string; pm?: string; framework?: string; scripts: string[]; script?: string; needsInstall?: boolean };
export type DevStatus = {
  state: "starting" | "running" | "exited" | "error";
  script: string; command: string; port: number; url: string; startedAt: number; exitCode: number | null; log: string;
};
export type DevServer = {
  detect: DevDetect | null; status: DevStatus | null; error: string; busy: boolean;
  start: (script: string) => void; stop: () => void;
};

const POLL_MS = 2000;

// Dev server of the selected preview source: what can be run (package.json scripts) and what is running.
export function useDevServer(src: string): DevServer {
  const [detect, setDetect] = useState<DevDetect | null>(null);
  const [status, setStatus] = useState<DevStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const srcRef = useRef(src);
  srcRef.current = src;

  const load = useCallback(async () => {
    const s = srcRef.current;
    if (!s) { setDetect(null); setStatus(null); return; }
    try {
      const j = await (await fetch("/api/devserver?src=" + encodeURIComponent(s))).json();
      if (s !== srcRef.current) return;
      setDetect(j.detect ?? null);
      setStatus(j.status ?? null);
    } catch { /* server unreachable: keep the last view */ }
  }, []);

  useEffect(() => {
    setDetect(null); setStatus(null); setError("");
    void load();
    return visibleInterval(() => void load(), POLL_MS);
  }, [src, load]);

  const post = async (path: string, body: object) => {
    setBusy(true); setError("");
    try {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setError(friendlyError(j.error || "", r.status).message);
      else if (j.status) setStatus(j.status);
      await load();
    } catch { setError("Sunucuya ulaşılamadı"); } finally { setBusy(false); }
  };

  return {
    detect, status, error, busy,
    start: script => void post("/api/devserver/start", { src, script }),
    stop: () => void post("/api/devserver/stop", { src }),
  };
}
