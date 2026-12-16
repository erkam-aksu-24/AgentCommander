import { visibleInterval } from "../../hooks/useVisibleInterval";
import { friendlyError } from "../../lib/errors";
import { t } from "../../i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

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
  // Another source starts from an empty view.
  const [shownSrc, setShownSrc] = useState(src);
  if (shownSrc !== src) {
    setShownSrc(src);
    setDetect(null); setStatus(null); setError("");
  }
  // Updated in the same commit as the reset above, so an answer for the previous source is dropped.
  const srcRef = useRef(src);
  useLayoutEffect(() => { srcRef.current = src; }, [src]);

  // State is only set once the request settles (an empty source has nothing to load: the reset above cleared it).
  const load = useCallback((): Promise<void> => {
    const s = srcRef.current;
    if (!s) return Promise.resolve();
    return fetch("/api/devserver?src=" + encodeURIComponent(s))
      .then(r => r.json())
      .then(j => {
        if (s !== srcRef.current) return;
        setDetect(j.detect ?? null);
        setStatus(j.status ?? null);
      }, () => { /* server unreachable: keep the last view */ });
  }, []);

  useEffect(() => {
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
    } catch { setError(t("live.dev.unreachable")); } finally { setBusy(false); }
  };

  return {
    detect, status, error, busy,
    start: script => void post("/api/devserver/start", { src, script }),
    stop: () => void post("/api/devserver/stop", { src }),
  };
}
