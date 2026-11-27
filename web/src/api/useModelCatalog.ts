import { useEffect, useState } from "react";

export type ModelOption = { id: string; name: string };
export type ModelCatalog = { agy: ModelOption[]; claude: string[]; all: ModelOption[]; loaded: boolean };

const FALLBACK_CLAUDE = ["haiku", "sonnet", "opus"];
const FAILED: ModelCatalog = { agy: [], claude: FALLBACK_CLAUDE, all: [], loaded: true };
const NOT_LOADED: ModelCatalog = { agy: [], claude: FALLBACK_CLAUDE, all: [], loaded: false };
let cache: ModelCatalog | null = null;
let pending: Promise<ModelCatalog> | null = null;

const list = (v: unknown): ModelOption[] => (Array.isArray(v) ? (v as ModelOption[]) : []);

function load(): Promise<ModelCatalog> {
  pending ??= fetch("/api/models")
    .then((r): Record<string, unknown> | Promise<Record<string, unknown>> => (r.ok ? r.json() : {}))
    .then((j): ModelCatalog => (cache = {
      agy: list(j.agy), all: list(j.all), loaded: true,
      claude: Array.isArray(j.claude) ? (j.claude as string[]) : FALLBACK_CLAUDE,
    }))
    .catch(() => (cache = FAILED));
  return pending;
}

/** Model catalog from /api/models, fetched once on first use; empty lists on failure. */
export function useModelCatalog(): ModelCatalog {
  const [cat, setCat] = useState<ModelCatalog>(cache ?? NOT_LOADED);
  useEffect(() => {
    if (cache) { setCat(cache); return; }
    let live = true;
    void load().then(c => { if (live) setCat(c); });
    return () => { live = false; };
  }, []);
  return cat;
}
