import { describe, expect, it, vi } from "vitest";
import { changeLanguage } from "./language";

describe("changeLanguage", () => {
  it("saves the server setting, then applies the language", async () => {
    const calls: string[] = [];
    const save = vi.fn(async (l: string) => { calls.push("save:" + l); });
    const apply = vi.fn((l: string) => { calls.push("apply:" + l); });
    expect(await changeLanguage("en", "tr", save, apply)).toBe(true);
    expect(calls).toEqual(["save:en", "apply:en"]);
  });
  it("does nothing for the current or an unknown language", async () => {
    const save = vi.fn(async () => {}), apply = vi.fn();
    expect(await changeLanguage("tr", "tr", save, apply)).toBe(false);
    expect(await changeLanguage("fr", "tr", save, apply)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
  it("still switches the UI when the server save fails", async () => {
    const apply = vi.fn();
    expect(await changeLanguage("tr", "en", () => Promise.reject(new Error("offline")), apply)).toBe(true);
    expect(apply).toHaveBeenCalledWith("tr");
  });
});
