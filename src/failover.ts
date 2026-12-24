/**
 * Automatic engine failover for workers.
 * When a worker run fails because its account is out of quota (429, usage limit, credits…), not signed in, or its CLI is not installed, that quota key (the engine,
 * or for OpenCode the engine + provider, see quotaKey) is put on a short cooldown and the task goes back to `todo`; the next time the dispatcher picks it, `applyFailover` swaps the level's primary
 * slot (settings.team) for its fallback slot (settings.fallback). Tasks started while the cooldown lasts go straight to the fallback,
 * so one exhausted provider does not block the whole board. The cooldown is in memory only (cleared on restart or on a good run).
 */
import { getEngine, quotaKey } from "./engines/index.js";
import { resolveRoute, validModel, type Route } from "./models.js";
import type { Engine, ModelInfo, Settings, Team, TeamSlot } from "./store.js";
import { t } from "./i18n/index.js";

/** How long an engine stays "exhausted" after a quota/login failure. */
export const COOLDOWN_MS = 30 * 60 * 1000;

/** An engine that is not installed: short, so it is used again soon after the user installs it (a wrong try costs no attempt). */
export const MISSING_COOLDOWN_MS = 5 * 60 * 1000;

export type FailKind = "quota" | "auth" | "missing";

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

/** Quota key of an engine+model (see quotaKey): one key per account that can run out, e.g. "agy" or "opencode:anthropic". */
export const keyOf = (slot: { engine: Engine; model: string }): string => quotaKey(getEngine(slot.engine) ?? { id: slot.engine }, slot.model);

const cooling = new Map<string, { until: number; kind: FailKind }>(); // by quota key

export function markExhausted(slot: { engine: Engine; model: string }, kind: FailKind, now = Date.now()): void {
  cooling.set(keyOf(slot), { until: now + (kind === "missing" ? MISSING_COOLDOWN_MS : COOLDOWN_MS), kind });
}

export function clearExhausted(slot: { engine: Engine; model: string }): void {
  cooling.delete(keyOf(slot));
}

export function exhausted(slot: { engine: Engine; model: string }, now = Date.now()): FailKind | null {
  const key = keyOf(slot);
  const c = cooling.get(key);
  if (!c) return null;
  if (c.until <= now) { cooling.delete(key); return null; }
  return c.kind;
}

/** Test helper. */
export function resetCooldowns(): void { cooling.clear(); }

/** The level's fallback slot if it is set, launchable and on a different quota (engine, or OpenCode provider) than `route`. */
export function fallbackSlot(route: Route, settings: Settings, known: Record<string, ModelInfo[]>): TeamSlot | null {
  const slot = settings.fallback?.[String(route.level)];
  if (!slot) return null;
  if (keyOf(slot) === keyOf(route)) return null; // same account: its quota/login is the same one that just failed
  return validModel(slot.engine, slot.model, known) ? slot : null;
}

/** Another provider on the same engine helps with quota/login, but not when the engine itself is not installed. */
const helps = (slot: TeamSlot, route: Route, kind: FailKind) => kind !== "missing" || slot.engine !== route.engine;

/** If `route`'s quota is cooling down and the level has a usable fallback on a quota that is not, returns the fallback route. */
export function applyFailover(route: Route, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now()): Route {
  const kind = exhausted(route, now);
  if (!kind) return route;
  const slot = fallbackSlot(route, settings, known);
  if (!slot || !helps(slot, route, kind) || exhausted(slot, now)) return route; // nothing better to run on: try the primary again
  return { engine: slot.engine, model: slot.model, level: route.level, why: t("dispatch.route.fallback", { level: route.level, key: keyOf(route), kind: failKindLabel(kind) }), fallbackFrom: route.engine, ...(route.profile ? { profile: route.profile } : {}) };
}

/** resolveRoute + failover: what the dispatcher actually launches. */
export function routeTask(task: { model?: string; level?: number; team?: string }, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now(), teams: Record<string, Pick<Team, "profile">> = {}): Route {
  return applyFailover(resolveRoute(task, settings, known, teams), settings, known, now);
}

/**
 * After a failed run: if the failure is quota/login (or `kind` says the engine is not installed) and the level has a usable fallback, cools the engine down and says how to retry.
 * Returns null when the task should stay blocked (ordinary error, no fallback, or the fallback is exhausted too).
 */
export function planFailover(route: Route, output: string, settings: Settings, known: Record<string, ModelInfo[]>, now = Date.now(), kind = classifyFailure(output)): { kind: FailKind; next: TeamSlot } | null {
  if (!kind) return null;
  markExhausted(route, kind, now); // even without a fallback: other levels' tasks on this quota can still switch to theirs
  const slot = fallbackSlot(route, settings, known);
  if (!slot || !helps(slot, route, kind) || exhausted(slot, now)) return null;
  return { kind, next: slot };
}

export const failKindLabel = (k: FailKind) => t(`dispatch.failKind.${k}`);
