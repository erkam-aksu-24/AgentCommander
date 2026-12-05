/** Automatic engine failover (src/failover.ts): npx tsx scripts/failover-test.ts */
import { strict as assert } from "node:assert";
import { applyFailover, classifyFailure, clearExhausted, exhausted, keyOf, planFailover, resetCooldowns, routeTask, COOLDOWN_MS } from "../src/failover.js";
import { CLAUDE_MODELS } from "../src/engines/claude.js";
import { defaultSettings } from "../src/store.js";

const ids = ["gemini-4-hydrogen-low", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-high", "gemini-4-neon-high", "gemini-4-neon-xhigh"];
const ocIds = ["anthropic/claude-sonnet-4-5", "anthropic/claude-haiku-4-5", "openai/gpt-5.5", "google/gemini-3-pro"];
const known = { agy: ids.map(id => ({ id, name: id })), claude: CLAUDE_MODELS, codex: [], opencode: ocIds.map(id => ({ id, name: id })) };
const settings = defaultSettings();
const t0 = 1_000_000;

// classification: only quota/login, and only from the tail
assert.equal(classifyFailure("Error: 429 Too Many Requests"), "quota");
assert.equal(classifyFailure("You've hit your usage limit. Resets at 5pm"), "quota");
assert.equal(classifyFailure("RESOURCE_EXHAUSTED: quota exceeded"), "quota");
assert.equal(classifyFailure("Credit balance is too low"), "quota");
assert.equal(classifyFailure("Not logged in · Please run /login"), "auth");
assert.equal(classifyFailure("401 Unauthorized: invalid api key"), "auth");
assert.equal(classifyFailure("TypeError: cannot read properties of undefined"), null);
assert.equal(classifyFailure("implemented 429 retry handling\n" + "x".repeat(4000) + "\nbuild failed"), null);

// level 3 = agy; a quota failure moves it to claude sonnet-medium and doesn't loop back
resetCooldowns();
const primary = routeTask({ level: 3 }, settings, known, t0);
assert.equal(primary.engine, "agy");
const plan = planFailover(primary, "...\nError: 429 rate limit exceeded", settings, known, t0);
assert.deepEqual(plan, { kind: "quota", next: { engine: "claude", model: "sonnet-medium" } });
const next = routeTask({ level: 3 }, settings, known, t0 + 1000);
assert.equal(next.engine, "claude"); assert.equal(next.model, "sonnet-medium"); assert.equal(next.fallbackFrom, "agy");
// other agy levels switch too while the cooldown lasts
assert.equal(routeTask({ level: 1 }, settings, known, t0 + 1000).engine, "claude");
// fallback fails with quota as well: its own fallback is the same engine → blocked (null), no ping-pong
assert.equal(planFailover(next, "usage limit reached", settings, known, t0 + 2000), null);
// both exhausted: run the primary again rather than nothing
assert.equal(routeTask({ level: 3 }, settings, known, t0 + 3000).engine, "agy");
// cooldown expires
assert.equal(routeTask({ level: 3 }, settings, known, t0 + COOLDOWN_MS + 5000).engine, "agy");

// ordinary errors keep the old behaviour
resetCooldowns();
assert.equal(planFailover(primary, "SyntaxError: Unexpected token", settings, known, t0), null);
assert.equal(routeTask({ level: 3 }, settings, known, t0).engine, "agy");

// fallback switched off (null) or on the same engine → no failover
resetCooldowns();
const off = { ...settings, fallback: { ...settings.fallback, "3": null } };
assert.equal(planFailover(primary, "429", off, known, t0), null);
const same = { ...settings, fallback: { ...settings.fallback, "3": { engine: "agy", model: "gemini-4-neon-high" } } };
resetCooldowns();
assert.equal(planFailover(primary, "429", same, known, t0), null);
// unknown fallback model → ignored
resetCooldowns();
const bogus = { ...settings, fallback: { ...settings.fallback, "3": { engine: "claude", model: "nope" } } };
assert.equal(planFailover(primary, "429", bogus, known, t0), null);
assert.equal(applyFailover(primary, bogus, known, t0).engine, "agy");

// OpenCode: quota is per provider, so an OpenCode fallback for an OpenCode primary works when the provider differs
assert.equal(keyOf({ engine: "opencode", model: "anthropic/claude-sonnet-4-5#high" }), "opencode:anthropic");
assert.equal(keyOf({ engine: "agy", model: "gemini-4-neon-high" }), "agy");
resetCooldowns();
const oc = {
  ...settings,
  team: { ...settings.team, "4": { engine: "opencode", model: "anthropic/claude-sonnet-4-5" } },
  fallback: { ...settings.fallback, "4": { engine: "opencode", model: "openai/gpt-5.5" } }
};
const ocPrimary = routeTask({ level: 4 }, oc, known, t0);
assert.equal(ocPrimary.model, "anthropic/claude-sonnet-4-5");
assert.deepEqual(planFailover(ocPrimary, "Error: 429 rate_limit_error", oc, known, t0), { kind: "quota", next: { engine: "opencode", model: "openai/gpt-5.5" } });
const ocNext = routeTask({ level: 4 }, oc, known, t0 + 1000);
assert.equal(ocNext.engine, "opencode"); assert.equal(ocNext.model, "openai/gpt-5.5"); assert.equal(ocNext.fallbackFrom, "opencode");
// an anthropic cooldown does not touch other OpenCode providers or other engines
assert.equal(exhausted({ engine: "opencode", model: "google/gemini-3-pro" }, t0 + 1000), null);
assert.equal(exhausted({ engine: "claude", model: "sonnet-high" }, t0 + 1000), null);
// same provider on OpenCode is still no fallback
resetCooldowns();
const ocSame = { ...oc, fallback: { ...oc.fallback, "4": { engine: "opencode", model: "anthropic/claude-haiku-4-5" } } };
assert.equal(planFailover(ocPrimary, "429", ocSame, known, t0), null);
// a good run clears only its own key
resetCooldowns();
planFailover(ocPrimary, "429", oc, known, t0);
clearExhausted({ engine: "opencode", model: "anthropic/claude-haiku-4-5" });
assert.equal(exhausted(ocPrimary, t0 + 1000), null);

console.log("failover: ok");
