/**
 * Automatic engine failover for workers.
 * When a worker run fails because its engine is out of quota (429, usage limit, credits…) or not signed in, the engine is put on a
 * short cooldown and the task goes back to `todo`; the next time the dispatcher picks it, `applyFailover` swaps the level's primary
 * slot (settings.team) for its fallback slot (settings.fallback). Tasks started while the cooldown lasts go straight to the fallback,
 * so one exhausted provider does not block the whole board. The cooldown is in memory only (cleared on restart or on a good run).
 */
import { resolveRoute, validModel, type Route } from "./models.js";
import type { Engine, ModelInfo, Settings, TeamSlot } from "./store.js";

/** How long an engine stays "exhausted" after a quota/login failure. */
export const COOLDOWN_MS = 30 * 60 * 1000;

export type FailKind = "quota" | "auth";

// Only the tail of the output is checked: the start is the agent's own work, which may legitimately talk about "429" or "auth".
const TAIL = 3000;
const QUOTA_RE = /\b429\b|rate[ _-]?limit|too many requests|quota|usage limit|limit reached|resource[ _-]?exhausted|insufficient[ _-]?(quota|credits?|balance)|credit balance|out of credits|overloaded/i;
const AUTH_RE = /not (logged|signed) in|please (log|sign) ?in|log ?in required|login required|\/login\b|unauthori[sz]ed|\b401\b|invalid api key|api key (is )?(missing|invalid|not set)|authentication (failed|required|error)|session (has )?expired|token (has )?expired/i;

/** Classifies a failed run's output: quota/rate limit, missing login, or null (an ordinary failure that stays blocked). */
export function classifyFailure(output: string): FailKind | null {
  const tail = output.slice(-TAIL);
  if (QUOTA_RE.test(tail)) return "quota";
  if (AUTH_RE.test(tail)) return "auth";
  return null;
}

const cooling = new Map<Engine, { until: number; kind: FailKind }>();

export function markExhausted(engine: Engine, kind: FailKind, now = Date.now()): void {
  cooling.set(engine, { until: now + COOLDOWN_MS, kind });
}

export function clearExhausted(engine: Engine): void {
  cooling.delete(engine);
}

export function exhausted(engine: Engine, now = Date.now()): FailKind | null {
  const c = cooling.get(engine);
  if (!c) return null;
  if (c.until <= now) { cooling.delete(engine); return null; }
  return c.kind;
}

/** Test helper. */
export function resetCooldowns(): void { cooling.clear(); }

/** The level's fallback slot if it is set, launchable and on a different engine/model than `route`. */
export function fallbackSlot(route: Route, settings: Settings, known: Record<string, ModelInfo[]>): TeamSlot | null {
  const slot = settings.fallback?.[String(route.level)];
  if (!slot) return null;
  if (slot.engine === route.engine) return null; // same provider: its quota/login is the same one that just failed
  return validModel(slot.engine, slot.model, known) ? slot : null;
}

const KIND_TR: Record<FailKind, string> = { quota: "kota/limit doldu", auth: "giriş yapılmamış" };

/** If `route`'s engine is cooling down and the level has a usable fallback on an engine that is not, returns the fallback route. */
export function applyFailover(route: Route, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now()): Route {
  const kind = exhausted(route.engine, now);
  if (!kind) return route;
  const slot = fallbackSlot(route, settings, known);
  if (!slot || exhausted(slot.engine, now)) return route; // nothing better to run on: try the primary again
  return { engine: slot.engine, model: slot.model, level: route.level, why: `seviye ${route.level} yedeği (${route.engine}: ${KIND_TR[kind]})`, fallbackFrom: route.engine };
}

/** resolveRoute + failover: what the dispatcher actually launches. */
export function routeTask(task: { model?: string; level?: number }, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now()): Route {
  return applyFailover(resolveRoute(task, settings, known), settings, known, now);
}

/**
 * After a failed run: if the failure is quota/login and the level has a usable fallback, cools the engine down and says how to retry.
 * Returns null when the task should stay blocked (ordinary error, no fallback, or the fallback is exhausted too).
 */
export function planFailover(route: Route, output: string, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now()): { kind: FailKind; next: TeamSlot } | null {
  const kind = classifyFailure(output);
  if (!kind) return null;
  markExhausted(route.engine, kind, now); // even without a fallback: other levels' tasks on this engine can still switch to theirs
  const slot = fallbackSlot(route, settings, known);
  if (!slot || exhausted(slot.engine, now)) return null;
  return { kind, next: slot };
}

export const failKindLabel = (k: FailKind) => KIND_TR[k];
