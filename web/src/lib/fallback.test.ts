import { describe, expect, it } from "vitest";
import type { EngineView } from "../api/types";
import { fallbackButtonTitle, fallbackDefaultModel, slotQuotaKey } from "./models";

const view = (id: string, over: Partial<EngineView>): EngineView => ({
  id, label: id, state: "ready", installHint: "", efforts: [], effortSep: null, canManage: false,
  managerCommands: "sandboxed", figma: false, permissions: [], models: [], ...over,
});
const agy = view("agy", { label: "Antigravity", models: [{ id: "gemini-x", name: "Gemini X" }], defaults: { levels: { 3: "gemini-x" } } });
const oc = view("opencode", {
  label: "OpenCode", effortSep: "#", quotaScope: "provider",
  models: [{ id: "anthropic/sonnet", name: "Sonnet" }, { id: "openai/gpt", name: "GPT" }],
});
const ocOne = view("opencode", { label: "OpenCode", effortSep: "#", quotaScope: "provider", models: [{ id: "anthropic/sonnet", name: "Sonnet" }] });
const empty = view("codex", { label: "Codex" });

describe("fallback helpers", () => {
  it("keys OpenCode quota by provider, other engines by engine", () => {
    expect(slotQuotaKey([oc, agy], { engine: "opencode", model: "anthropic/sonnet#high" })).toBe("opencode:anthropic");
    expect(slotQuotaKey([oc, agy], { engine: "agy", model: "gemini-x" })).toBe("agy");
    expect(slotQuotaKey([], { engine: "gone", model: "a/b" })).toBe("gone");
  });
  it("offers OpenCode as fallback for an agy primary", () => {
    expect(fallbackDefaultModel(oc, { engine: "agy", model: "gemini-x" }, [oc, agy], 3)).toBe("anthropic/sonnet");
  });
  it("offers an OpenCode model of another provider when the primary is OpenCode", () => {
    const primary = { engine: "opencode", model: "anthropic/sonnet" };
    expect(fallbackDefaultModel(oc, primary, [oc, agy], 3)).toBe("openai/gpt");
    expect(fallbackButtonTitle(oc, primary, [oc, agy], 3)).toBeUndefined();
  });
  it("disables OpenCode when it has no other provider, and same-engine agy", () => {
    const primary = { engine: "opencode", model: "anthropic/sonnet" };
    expect(fallbackDefaultModel(ocOne, primary, [ocOne], 3)).toBeUndefined();
    expect(fallbackButtonTitle(ocOne, primary, [ocOne], 3)).toMatch(/farklı bir sağlayıcının modeli/);
    expect(fallbackDefaultModel(agy, { engine: "agy", model: "gemini-x" }, [agy], 3)).toBeUndefined();
  });
  it("explains an engine without a model list", () => {
    expect(fallbackDefaultModel(empty, { engine: "agy", model: "gemini-x" }, [empty, agy], 3)).toBeUndefined();
    expect(fallbackButtonTitle(empty, { engine: "agy", model: "gemini-x" }, [empty, agy], 3)).toBe("Codex: Model listesi alınamadı.");
  });
});
