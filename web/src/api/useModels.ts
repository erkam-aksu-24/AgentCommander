import { useEffect, useState } from "react";

export type ModelOption = { id: string; name: string };

let cache: ModelOption[] | null = null;
let pending: Promise<ModelOption[]> | null = null;

function load(): Promise<ModelOption[]> {
  pending ??= fetch("/api/models")
    .then(r => (r.ok ? r.json() : { all: [] }))
    .then(j => (cache = Array.isArray(j.all) ? (j.all as ModelOption[]) : []))
    .catch(() => (cache = []));
  return pending;
}

/** Model choices from /api/models, fetched once on first use; empty on failure. */
export function useModels(): ModelOption[] {
  const [models, setModels] = useState<ModelOption[]>(cache ?? []);
  useEffect(() => {
    if (cache) return;
    let live = true;
    void load().then(m => { if (live) setModels(m); });
    return () => { live = false; };
  }, []);
  return models;
}
