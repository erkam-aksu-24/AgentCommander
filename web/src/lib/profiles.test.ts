import { describe, expect, it } from "vitest";
import type { AgentProfile, ApiState } from "../api/types";
import { ownPermission, profileForm, profileList, profileUse } from "./profiles";

const p = (name: string, o: Partial<AgentProfile> = {}): AgentProfile => ({ name, engine: "claude", model: "opus", skills: [], createdAt: "", ...o });
const s = {
  teams: { ui: { name: "ui", profile: "b" }, api: { name: "api", profile: "b" }, db: { name: "db" } },
  settings: { permission: "sandbox", team: { "3": { engine: "agy", model: "x" }, "5": { engine: "agy", model: "x", profile: "b" }, "2": { engine: "agy", model: "x", profile: "b" } }, profiles: { b: p("b", { permission: "full" }), a: p("a", { permission: "sandbox" }), c: p("c") } }
} as unknown as ApiState;

describe("agent profiles", () => {
  it("lists them by name, with where they are used", () => {
    expect(profileList(s).map(x => x.name)).toEqual(["a", "b", "c"]);
    expect(profileList({ settings: {} } as ApiState)).toEqual([]);
    expect(profileUse(s, "b")).toEqual({ levels: [2, 5], teams: ["api", "ui"] });
    expect(profileUse(s, "c")).toEqual({ levels: [], teams: [] });
  });
  it("names those that do not follow the general permission mode", () => {
    expect(ownPermission(s).map(x => x.name)).toEqual(["b"]);
  });
  it("a new form starts from the middle level's model", () => {
    expect(profileForm(s, null)).toMatchObject({ name: "", engine: "agy", model: "x", permission: "", skills: [] });
    expect(profileForm(s, p("b", { permission: "full", skills: ["k"] }))).toMatchObject({ name: "b", engine: "claude", permission: "full", skills: ["k"], instructions: "" });
  });
});
