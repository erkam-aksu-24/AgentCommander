import { useSyncExternalStore } from "react";
import { postJson } from "./client";
import type { EngineView } from "./types";

export type Engines = { engines: EngineView[]; loaded: boolean };

let cache: EngineView[] | null = null;
let pending: Promise<void> | null = null;
const subscribers = new Set<() => void>();

function publish(list: EngineView[]) {
  cache = list;
  subscribers.forEach(f => f());
}

function load(): Promise<void> {
  pending ??= fetch("/api/engines")
    .then((r): Record<string, unknown> | Promise<Record<string, unknown>> => (r.ok ? r.json() : {}))
    .then(j => publish(Array.isArray(j.engines) ? (j.engines as EngineView[]) : []))
    .catch(() => publish([]))
    .finally(() => { if (!cache?.length) pending = null; });
  return pending;
}

/** Loads the engine list again after a failed first load (an in-flight load is shared). */
export function reloadEngines(): Promise<void> {
  return load();
}

/** Re-checks one engine's status and models on the server and shares the result with every useEngines user. */
export async function refreshEngine(id: string): Promise<EngineView | null> {
  const r = await postJson("/api/engines/" + encodeURIComponent(id) + "/refresh", {});
  if (!r.ok) return null;
  const e = r.data as EngineView;
  if (cache) publish(cache.map(x => (x.id === e.id ? e : x)));
  return e;
}

/** Installs or refreshes an engine's global manager MCP link on the server and publishes the updated view. */
export async function setupManager(id: string): Promise<{ engine: EngineView | null; error?: string }> {
  const r = await postJson("/api/engines/" + encodeURIComponent(id) + "/manager-setup", {});
  if (!r.ok) return { engine: null, error: r.error };
  const e = r.data as EngineView;
  if (cache) publish(cache.map(x => (x.id === e.id ? e : x)));
  return { engine: e };
}

function subscribe(onChange: () => void): () => void {
  subscribers.add(onChange);
  if (!cache?.length) void load();
  return () => { subscribers.delete(onChange); };
}

const getCache = () => cache;

/** Engines from /api/engines, fetched once on first use (the first answer can take a few seconds); empty on failure. */
export function useEngines(): Engines {
  const list = useSyncExternalStore(subscribe, getCache);
  return { engines: list ?? [], loaded: list !== null };
}
