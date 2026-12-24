import { describe, expect, it } from "vitest";
import { agentProfile, dropProfile, levelSlot, taskProfile } from "../../src/profiles.js";
import { COOLDOWN_MS, markExhausted, resetCooldowns, routeTask } from "../../src/failover.js";
import { modelsReport, resolveRoute } from "../../src/models.js";
import { teamTable, teamsBlock, workerPrompt } from "../../src/prompts.js";
import { defaultSettings, type AgentProfile, type Settings, type Task, type Team } from "../../src/store.js";

const profile = (name: string, o: Partial<AgentProfile> = {}): AgentProfile => ({ name, engine: "claude", model: "opus-high", skills: [], createdAt: "", ...o });
const settings = (): Settings => {
  const s = defaultSettings();
  s.profiles = { titiz: profile("titiz", { description: "careful", instructions: "Test first." }), hizli: profile("hizli", { model: "haiku" }) };
  s.team["2"]!.profile = "titiz";
  return s;
};
const teams = { ui: { name: "ui", profile: "hizli" } as Team, api: { name: "api" } as Team };

describe("agent profiles", () => {
  it("are looked up by own names only", () => {
    expect(agentProfile(settings(), "titiz")?.model).toBe("opus-high");
    for (const n of [undefined, "yok", "constructor", "__proto__"]) expect(agentProfile(settings(), n)).toBeUndefined();
    expect(agentProfile(defaultSettings(), "titiz")).toBeUndefined();
  });
  it("the team's profile goes before the level's", () => {
    const s = settings();
    expect(taskProfile(s, teams, { level: 2 })?.name).toBe("titiz");
    expect(taskProfile(s, teams, { level: 2, team: "ui" })?.name).toBe("hizli");
    expect(taskProfile(s, teams, { level: 2, team: "api" })?.name).toBe("titiz");
    expect(taskProfile(s, teams, { level: 5, team: "constructor" })).toBeUndefined();
  });
  it("a level shows the profile's model, and its own again without it", () => {
    const s = settings(), own = { engine: s.team["2"]!.engine, model: s.team["2"]!.model };
    expect(levelSlot(s, 2)).toEqual({ engine: "claude", model: "opus-high", profile: "titiz" });
    expect(dropProfile(s, "yok")).toBe(false);
    expect(dropProfile(s, "titiz")).toBe(true);
    expect(levelSlot(s, 2)).toEqual(own);
    expect(s.team["2"]).toEqual(own);
    dropProfile(s, "hizli");
    expect(s.profiles).toBeUndefined();
  });
});

describe("routing with profiles", () => {
  it("settings without profiles route as before", () => {
    const s = defaultSettings();
    expect(resolveRoute({ level: 4 }, s, {})).toEqual({ engine: "claude", model: "sonnet-high", level: 4, why: "seviye 4" });
  });
  it("runs on the profile's model; the task's own model replaces only the model", () => {
    const s = settings();
    expect(resolveRoute({ level: 2 }, s, {})).toMatchObject({ engine: "claude", model: "opus-high", profile: "titiz", why: 'seviye 2, "titiz" profili' });
    expect(resolveRoute({ level: 2, team: "ui" }, s, {}, teams)).toMatchObject({ model: "haiku", profile: "hizli" });
    expect(resolveRoute({ level: 2, model: "claude:sonnet" }, s, {})).toMatchObject({ model: "sonnet", profile: "titiz" });
  });
  it("a profile whose model is gone falls back to the level's model but keeps its instructions", () => {
    const s = settings();
    s.team["4"]!.profile = "bozuk"; s.profiles!.bozuk = profile("bozuk", { model: "no-such-model" });
    expect(resolveRoute({ level: 4 }, s, {})).toMatchObject({ engine: "claude", model: "sonnet-high", profile: "bozuk" });
  });
  it("the fallback after a quota error keeps the profile", () => {
    const s = settings(), t0 = 1_000_000;
    s.fallback!["2"] = { engine: "codex", model: "gpt-5" };
    const known = { codex: [{ id: "gpt-5", name: "gpt-5" }] };
    resetCooldowns();
    markExhausted({ engine: "claude", model: "opus-high" }, "quota", t0);
    expect(routeTask({ level: 2 }, s, known, t0 + 1)).toMatchObject({ engine: "codex", model: "gpt-5", profile: "titiz", fallbackFrom: "claude" });
    expect(routeTask({ level: 2 }, s, known, t0 + COOLDOWN_MS + 1)).toMatchObject({ engine: "claude", profile: "titiz" });
    resetCooldowns();
  });
});

describe("profiles in prompts", () => {
  const task = { id: 1, title: "T", description: "D", log: [] } as unknown as Task;
  const prompt = (p?: Partial<AgentProfile>) => workerPrompt("w", task, "/w", [], "", undefined, "tr", false, { ...(p ? { profile: profile("titiz", p) } : {}), index: [], skillsDir: "/s", bridges: [] });
  it("the worker gets the role; an empty profile adds nothing", () => {
    expect(prompt({ description: "careful", instructions: " Test first. " })).toMatch(/## Your role: "titiz" — careful\nTest first\./);
    expect(prompt({})).toBe(prompt());
  });
  it("the manager sees which profile does what", () => {
    expect(teamTable(settings())).toContain('- Level 2 (Basit): Claude Code / opus-high — agent profile "titiz": careful');
    expect(modelsReport({}, settings())).toContain('claude / opus-high (profile "titiz")');
    expect(teamsBlock({ ui: { name: "ui", skills: [], startAfter: [], talksTo: [], createdAt: "", profile: "hizli" } })).toContain('run as the agent profile "hizli"');
  });
});
