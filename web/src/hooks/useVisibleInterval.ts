import { useEffect, useRef } from "react";

/**
 * setInterval that pauses while the tab is hidden and runs `cb` once as soon as it is visible again.
 * Returns the cleanup function. Use it inside effects that own their own closure.
 */
export function visibleInterval(cb: () => void, ms: number): () => void {
  let id: number | undefined;
  const stop = () => { if (id !== undefined) { clearInterval(id); id = undefined; } };
  const start = () => { if (id === undefined) id = window.setInterval(cb, ms); };
  const onVis = () => {
    if (document.visibilityState === "hidden") stop();
    else { stop(); cb(); start(); }
  };
  if (document.visibilityState !== "hidden") start();
  document.addEventListener("visibilitychange", onVis);
  return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
}

/** Hook form of visibleInterval. `ms = null` disables it; the latest `cb` is always used. */
export function useVisibleInterval(cb: () => void, ms: number | null): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => (ms == null ? undefined : visibleInterval(() => ref.current(), ms)), [ms]);
}
