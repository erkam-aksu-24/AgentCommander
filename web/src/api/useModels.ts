import { useEffect, useState } from "react";

export type ModelOption = { id: string; name: string };

let cache: ModelOption[] | null = null;
let pending: Promise<ModelOption[]> | null = null;

function load(): Promise<ModelOption[]> {
  pending ??= fetch("/api/models")
    .then((r): Record<string, unknown> | Promise<Record<string, unknown>> => (r.ok ? r.json() : {}))
    .then(j => (cache = Array.isArray(j.all) ? (j.all as ModelOption[]) : []))
    .catch(() => (cache = []));
  return pending;
}

/** Qualified model choices of every engine from /api/models, fetched once on first use; empty on failure. */
export function useModels(): ModelOption[] {
  const [all, setAll] = useState<ModelOption[]>(cache ?? []);
  useEffect(() => {
    if (cache) { setAll(cache); return; }
    let live = true;
    void load().then(c => { if (live) setAll(c); });
    return () => { live = false; };
  }, []);
  return all;
}
