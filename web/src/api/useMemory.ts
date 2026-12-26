import { useCallback, useEffect, useRef, useState } from "react";
import { useVisibleInterval } from "../hooks/useVisibleInterval";
import { friendlyError } from "../lib/errors";
import type { MemoryView } from "../../../src/memory-config";

const REFRESH_MS = 10_000;
const SEARCH_DELAY_MS = 250;

/** GET /api/memory for one project ("" = general), search and status, refreshed every 10 s. */
export function useMemory(project: string, search: string, status: "active" | "stale") {
  const [q, setQ] = useState(() => search.trim());
  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(id);
  }, [search]);
  const query = new URLSearchParams({ project, q, status }).toString();
  const [result, setResult] = useState<{ query: string; view: MemoryView | null; error: string } | null>(null);
  const latest = useRef(0);
  // Only the newest request may write its answer, and an answer is shown only under the request it belongs to.
  const load = useCallback((): Promise<void> => {
    const seq = ++latest.current;
    return fetch("/api/memory?" + query)
      .then(r => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json() as Promise<MemoryView>;
      })
      .then(
        view => { if (seq === latest.current) setResult({ query, view, error: "" }); },
        e => { if (seq === latest.current) setResult(prev => ({ query, view: prev?.query === query ? prev.view : null, error: friendlyError(e).message })); });
  }, [query]);
  useEffect(() => { void load(); }, [load]);
  useVisibleInterval(() => void load(), REFRESH_MS);
  const current = result?.query === query ? result : null;
  return { view: current?.view ?? null, error: current?.error ?? "", q, reload: load };
}
