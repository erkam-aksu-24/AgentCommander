import { describe, expect, it } from "vitest";
import type { ApiState, EngineView, Run, Skill, Task } from "../api/types";
import { effortOptions, engineLabel, engineModelOptions, filterModelOptions, groupModelOptions, isFreeModel, joinModel, levelDefaultModel, levelSkillInfo, levelUsage, managerDefaultModel, managerEngines, modelGroup, modelOptionText, modelShortName, nextLevels, permFallbackNote, runKindTag, runLabel, splitList, splitModel, stateBadge, stepIndex } from "./models";

function stateWith(partial: Record<string, unknown>): ApiState {
  return {
    nextMessageId: 1, nextTaskId: 1, messages: [], tasks: [], notes: {}, locks: {}, agents: {}, cursors: {},
    profiles: {}, skills: {}, projects: {}, teams: {}, runs: [], nextRunId: 1,
    settings: { manager: { engine: "claude", model: "opus" }, parallel: 2, paused: false },
    dir: "", me: "you", displayName: "You", version: "1", buildId: 1, cpu: 0, now: Date.now(), running: [], managerBusy: false,
    ...partial,
  } as unknown as ApiState;
}

const tk = (id: number, status: Task["status"], level?: number, title = ""): Task => ({ id, status, level, title }) as Task;
const sk = (name: string, size: number, extra: Partial<Skill> = {}): Skill => ({ name, size, global: false, ...extra }) as Skill;
const run = (partial: Partial<Run>): Run => ({ id: 1, ...partial }) as Run;
const view = (id: string, over: Partial<EngineView>): EngineView => ({
  id, label: id, state: "ready", installHint: "", efforts: [], effortSep: null, canManage: false,
  managerCommands: "sandboxed", figma: false, permissions: [], models: [], ...over,
});
const claudeView = view("claude", {
  label: "Claude Code", efforts: ["low", "high", "xhigh"], effortSep: "-", canManage: true,
  models: [{ id: "haiku", name: "Claude Haiku" }, { id: "haiku-low", name: "Claude Haiku (Low)" }, { id: "opus", name: "Claude Opus" }, { id: "opus-high", name: "Claude Opus (High)" }],
});
const codexView = view("codex", { label: "Codex", efforts: ["low", "high"], effortSep: "@", canManage: true, models: [{ id: "gpt-5.5", name: "GPT-5.5" }, { id: "gpt-5.4", name: "GPT-5.4" }] });
const agyView = view("agy", { label: "Antigravity", models: [{ id: "gemini-x", name: "Gemini X" }] });
const opencodeView = view("opencode", { label: "OpenCode", efforts: ["low", "medium", "high", "xhigh", "max"], effortSep: "#", canManage: true });

const s = stateWith({
  tasks: [tk(1, "todo", 2), tk(2, "done", 2), tk(3, "todo"), tk(7, "todo", 4, "Login")],
  skills: {
    a: sk("a", 4096, { levels: [2] }),
    b: sk("b", 6144, { levels: [2, 3] }),
    g: sk("g", 6144, { global: true }),
    c: sk("c", 9999),
  },
});

describe("models helpers", () => {
  it("splitModel / joinModel follow the engine's effort separator", () => {
    expect(splitModel("gpt-5.5@high", codexView)).toEqual({ base: "gpt-5.5", effort: "high" });
    expect(splitModel("gpt-5.5", codexView)).toEqual({ base: "gpt-5.5", effort: "" });
    expect(splitModel("bad@model@high", codexView)).toEqual({ base: "bad@model@high", effort: "" });
    expect(splitModel("opus-xhigh", claudeView)).toEqual({ base: "opus", effort: "xhigh" });
    expect(splitModel("weird-name", claudeView)).toEqual({ base: "weird-name", effort: "" });
    expect(splitModel("-high", claudeView)).toEqual({ base: "-high", effort: "" });
    expect(splitModel("m-very-high", view("x", { efforts: ["high", "very-high"], effortSep: "-" }))).toEqual({ base: "m", effort: "very-high" });
    expect(splitModel("p/m#high", view("oc", { efforts: ["low", "high"], effortSep: "#" }))).toEqual({ base: "p/m", effort: "high" });
    expect(joinModel("p/m", "high", view("oc", { efforts: ["low", "high"], effortSep: "#" }))).toBe("p/m#high");
    expect(splitModel("openrouter/~a/b:free#high", opencodeView)).toEqual({ base: "openrouter/~a/b:free", effort: "high" });
    expect(joinModel("openrouter/~a/b:free", "high", opencodeView)).toBe("openrouter/~a/b:free#high");
    expect(joinModel("openrouter/~a/b:free", "", opencodeView)).toBe("openrouter/~a/b:free");
    expect(splitModel("gemini-x-high", agyView)).toEqual({ base: "gemini-x-high", effort: "" });
    expect(joinModel("opus", "", claudeView)).toBe("opus");
    expect(joinModel("opus", "high", claudeView)).toBe("opus-high");
    expect(joinModel("gpt-5.5", "low", codexView)).toBe("gpt-5.5@low");
    expect(joinModel("gemini-x", "high", agyView)).toBe("gemini-x");
  });
  it("engineModelOptions lists base models and keeps an unknown current one", () => {
    expect(engineModelOptions(claudeView, "opus-high")).toEqual([{ id: "haiku", name: "Claude Haiku" }, { id: "opus", name: "Claude Opus" }]);
    const opts = engineModelOptions(claudeView, "opus-weird");
    expect(opts[opts.length - 1]).toEqual({ id: "opus-weird", name: "opus-weird" });
    const customEffortOpts = engineModelOptions(claudeView, "fable-high");
    expect(customEffortOpts[customEffortOpts.length - 1]).toEqual({ id: "fable", name: "fable" });
    expect(engineModelOptions(agyView, "")).toEqual(agyView.models);
    expect(engineModelOptions(view("agy", {}), "gemini-4-hydrogen-low")).toEqual([{ id: "gemini-4-hydrogen-low", name: "gemini-4-hydrogen-low" }]);
    expect(engineModelOptions(codexView, "gpt-5.4@high").map(o => o.id)).toEqual(["gpt-5.5", "gpt-5.4"]);
  });
  it("filterModelOptions filters case-insensitively by id or name", () => {
    const opts = [
      { id: "opencode/big-pickle", name: "opencode/big-pickle" },
      { id: "google/gemini-4-neon", name: "Gemini" },
    ];
    expect(filterModelOptions(opts, "GEM")).toEqual([opts[1]]);
    expect(filterModelOptions(opts, "google/")).toEqual([opts[1]]);
    expect(filterModelOptions([{ id: "x/y", name: "Alpha Display" }], "display")).toEqual([{ id: "x/y", name: "Alpha Display" }]);
    expect(filterModelOptions(opts, "")).toEqual(opts);
    expect(filterModelOptions(opts, "   ")).toEqual(opts);
    expect(filterModelOptions(opts, "nope")).toEqual([]);
  });
  it("modelGroup and modelShortName split on the first slash", () => {
    expect(modelGroup("openrouter/nvidia/x:free")).toBe("openrouter");
    expect(modelGroup("opencode/big-pickle")).toBe("opencode");
    expect(modelGroup("opus")).toBe("");
    expect(modelGroup("")).toBe("");
    expect(modelGroup("/leading")).toBe("");
    expect(modelShortName("openrouter/nvidia/x:free")).toBe("nvidia/x:free");
    expect(modelShortName("opencode/big-pickle")).toBe("big-pickle");
    expect(modelShortName("opus")).toBe("opus");
    expect(modelShortName("")).toBe("");
    expect(modelShortName("/leading")).toBe("/leading");
  });
  it("modelOptionText never repeats the id", () => {
    expect(modelOptionText({ id: "opus", name: "Claude Opus" })).toEqual({ label: "Claude Opus", id: "opus" });
    expect(modelOptionText({ id: "opus", name: "opus" })).toEqual({ label: "opus", id: "" });
    expect(modelOptionText({ id: "opencode/big-pickle", name: "Big Pickle" })).toEqual({ label: "Big Pickle", id: "big-pickle" });
    expect(modelOptionText({ id: "opencode/big-pickle", name: "opencode/big-pickle" })).toEqual({ label: "big-pickle", id: "" });
    expect(modelOptionText({ id: "opencode/big-pickle", name: "big-pickle" })).toEqual({ label: "big-pickle", id: "" });
  });
  it("groupModelOptions preserves first-seen group order and item order", () => {
    expect(groupModelOptions([])).toEqual([]);
    const opts = [
      { id: "openrouter/a", name: "openrouter/a" },
      { id: "opencode/x", name: "opencode/x" },
      { id: "openrouter/b", name: "openrouter/b" },
      { id: "opus", name: "Claude Opus" },
      { id: "opencode/y", name: "opencode/y" },
      { id: "haiku", name: "Claude Haiku" },
    ];
    expect(groupModelOptions(opts)).toEqual([
      { group: "openrouter", items: [opts[0], opts[2]] },
      { group: "opencode", items: [opts[1], opts[4]] },
      { group: "", items: [opts[3], opts[5]] },
    ]);
    expect(groupModelOptions([opts[3], opts[5]])).toEqual([{ group: "", items: [opts[3], opts[5]] }]);
  });
  it("isFreeModel detects :free and -free suffixes case-insensitively", () => {
    expect(isFreeModel("openrouter/nvidia/x:free")).toBe(true);
    expect(isFreeModel("opencode/deepseek-v4.1-flash-free")).toBe(true);
    expect(isFreeModel("openrouter/nvidia/x:FREE")).toBe(true);
    expect(isFreeModel("opencode/deepseek-Free")).toBe(true);
    expect(isFreeModel("freeform-7b")).toBe(false);
    expect(isFreeModel("opencode/big-pickle")).toBe(false);
    expect(isFreeModel("free")).toBe(false);
    expect(isFreeModel("")).toBe(false);
  });
  it("stepIndex clamps keyboard movement and returns -1 when empty", () => {
    expect(stepIndex(0, 0, 1)).toBe(-1);
    expect(stepIndex(0, -1, 1)).toBe(-1);
    expect(stepIndex(0, 0, -1)).toBe(-1);
    expect(stepIndex(5, 1, 1)).toBe(2);
    expect(stepIndex(5, 2, -1)).toBe(1);
    expect(stepIndex(5, 0, -1)).toBe(0);
    expect(stepIndex(5, 4, 1)).toBe(4);
    expect(stepIndex(5, -1, 1)).toBe(0);
    expect(stepIndex(5, -1, -1)).toBe(0);
    expect(stepIndex(1, 0, 1)).toBe(0);
    expect(stepIndex(1, 0, -1)).toBe(0);
    expect(stepIndex(5, 1, 10)).toBe(4);
    expect(stepIndex(5, 3, -10)).toBe(0);
  });
  it("levelDefaultModel / managerDefaultModel prefer the engine's declared default when it is usable", () => {
    const claudeDefaults = { levels: { 1: "haiku-low", 3: "sonnet-medium", 6: "opus-xhigh" }, manager: "sonnet" };
    const cl = { ...claudeView, defaults: claudeDefaults };
    expect(levelDefaultModel(cl, 6)).toBe("opus-xhigh");                 // base "opus" is listed; the effort comes with the default
    expect(levelDefaultModel(cl, 1)).toBe("haiku-low");
    expect(levelDefaultModel(cl, 3)).toBe("haiku");                      // base "sonnet" not listed -> first model
    expect(levelDefaultModel(cl, 4)).toBe("haiku");                      // no default for the level -> first model
    expect(managerDefaultModel(cl)).toBe("haiku");
    const clFull = { ...cl, models: [...cl.models, { id: "sonnet", name: "Claude Sonnet" }] };
    expect(managerDefaultModel(clFull)).toBe("sonnet");
    const ag = { ...agyView, defaults: { levels: { 6: "gemini-4-neon-xhigh", 2: "bad id" } } };
    expect(levelDefaultModel(ag, 6)).toBe("gemini-x");                   // not listed -> first model
    expect(levelDefaultModel({ ...ag, models: [...ag.models, { id: "gemini-4-neon-xhigh", name: "Neon" }] }, 6)).toBe("gemini-4-neon-xhigh");
    expect(levelDefaultModel({ ...ag, models: [] }, 6)).toBe("gemini-4-neon-xhigh"); // empty list: a well-formed default is used
    expect(levelDefaultModel({ ...ag, models: [] }, 2)).toBeUndefined();          // empty list and a malformed default
    expect(levelDefaultModel({ ...ag, models: [] }, 1)).toBeUndefined();          // empty list and no default
    expect(managerDefaultModel(ag)).toBe("gemini-x");
    expect(levelDefaultModel(codexView, 5)).toBe("gpt-5.5");             // no defaults declared -> first model
    expect(managerDefaultModel(codexView)).toBe("gpt-5.5");
  });
  it("effortOptions", () => {
    expect(effortOptions(claudeView).map(o => o.id)).toEqual(["", "low", "high", "xhigh"]);
    expect(effortOptions(claudeView)[3].label).toBe("XHigh efor");
    expect(effortOptions(agyView)).toEqual([]);
  });
  it("managerEngines, engineLabel and stateBadge", () => {
    const all = [agyView, claudeView, codexView];
    expect(managerEngines(all).map(e => e.id)).toEqual(["claude", "codex"]);
    expect(engineLabel(all, "claude")).toBe("Claude Code");
    expect(engineLabel(all, undefined)).toBe("Antigravity");
    expect(engineLabel([], "codex")).toBe("codex");
    expect(engineLabel([], undefined)).toBe("agy");
    expect(stateBadge("missing")).toEqual({ text: "Kurulu değil", cls: "bad" });
    expect(stateBadge("logged-out")).toEqual({ text: "Giriş gerekli", cls: "warn" });
    expect(stateBadge("ready")).toEqual({ text: "Hazır", cls: "ok" });
  });
  it("levelUsage and levelSkillInfo", () => {
    expect(levelUsage(s, 2)).toEqual({ open: 1, total: 2, skills: 2 });
    expect(levelUsage(s, 3)).toEqual({ open: 1, total: 1, skills: 1 });
    expect(levelSkillInfo(s, 2)).toEqual({ applied: 2, globals: 1, kb: 16, over: true });
    expect(levelSkillInfo(s, 4)).toEqual({ applied: 0, globals: 1, kb: 6, over: false });
  });
  it("levelUsage leaves out tasks of archived projects", () => {
    const archived = { ...s, projects: { old: { archivedAt: "2026-01-01T00:00:00Z" } }, tasks: [...s.tasks, { ...s.tasks[0]!, id: 99, level: 2, status: "todo", project: "old" }] } as unknown as typeof s;
    expect(levelUsage(archived, 2)).toMatchObject({ open: 1, total: 2 });
  });
  it("nextLevels", () => {
    expect(nextLevels(undefined, 3, true)).toEqual([3]);
    expect(nextLevels([5, 1], 3, true)).toEqual([1, 3, 5]);
    expect(nextLevels([1, 3], 3, true)).toEqual([1, 3]);
    expect(nextLevels([1, 3], 3, false)).toEqual([1]);
  });
  it("runLabel and runKindTag", () => {
    expect(runLabel(s, run({ kind: "plan", project: "web" }))).toBe("Plan: web");
    expect(runLabel(s, run({ kind: "interview", project: "web" }))).toBe("Tanımlama: web");
    expect(runLabel(s, run({ kind: "chat" }))).toBe("Mesaja yanıt");
    expect(runLabel(s, run({ kind: "review" }))).toBe("İnceleme");
    expect(runLabel(s, run({ kind: "worker", taskId: 7 }))).toBe("#7 Login");
    expect(runLabel(s, run({ kind: "worker", taskId: 99 }))).toBe("Görev");
    expect(runKindTag("triage")).toBe("TRİYAJ");
    expect(runKindTag("interview")).toBe("TANIMLAMA");
    expect(runKindTag(undefined)).toBe("İŞÇİ");
  });
  it("splitList", () => {
    expect(splitList(" read_url(a)\n\n write_file(b) \n", "lines")).toEqual(["read_url(a)", "write_file(b)"]);
    expect(splitList("git, npm  node,,", "commas")).toEqual(["git", "npm", "node"]);
  });
  it("permFallbackNote names engines without the chosen mode", () => {
    const engines = [
      view("claude", { label: "Claude Code", permissions: ["edits", "full"] }),
      view("agy", { label: "Antigravity", permissions: ["edits", "sandbox", "full"] }),
      view("opencode", { label: "OpenCode", permissions: ["edits", "full"] }),
    ];
    expect(permFallbackNote(engines, "sandbox")).toBe("Claude Code ve OpenCode: korumalı alanı yok. Dosya düzenler ve yalnızca aşağıdaki listedeki komutları çalıştırır.");
    expect(permFallbackNote(engines, "edits")).toBe("");
    expect(permFallbackNote(engines, "full")).toBe("");
  });
});

describe("memory agent runs", () => {
  it("are labelled with their project, or as general", async () => {
    const { runKindTag, runLabel } = await import("./models");
    const s = { tasks: [] } as unknown as Parameters<typeof runLabel>[0];
    const run = { id: 1, taskId: 0, kind: "memory" } as unknown as Parameters<typeof runLabel>[1];
    expect(runLabel(s, run)).toBe("Hafıza: Genel");
    expect(runLabel(s, { ...run, project: "shop" })).toBe("Hafıza: shop");
    expect(runKindTag("memory")).toBe("HAFIZA");
  });
});
