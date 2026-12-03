import { describe, expect, it } from "vitest";
import type { Skill } from "../../api/types";
import { CMDS, commandHints } from "./commands";

describe("commandHints", () => {
  it("lists commands by prefix; optional args get no trailing space", () => {
    expect(commandHints("/du", {}).map(h => h.insert)).toEqual(["/durum", "/duraklat"]);
  });

  it("required args end the insert with a space", () => {
    expect(commandHints("/plan", {})[0].insert).toBe("/planla ");
  });

  it("builds label and hint from the command table", () => {
    expect(commandHints("/planla", {})[0]).toEqual({ insert: "/planla ", label: "/planla <proje>", hint: "projeyi üst ajana planlatır", skill: false });
  });

  it("/model takes an optional engine prefix", () => {
    expect(commandHints("/model", {})[0]).toEqual({ insert: "/model ", label: "/model [<motor>:]<model>", hint: "üst ajanın motoru, modeli ve eforu (ör. opus-high, claude:opus)", skill: false });
  });

  it("gives no hints after a space or without a slash", () => {
    expect(commandHints("/durum x", {})).toEqual([]);
    expect(commandHints("durum", {})).toEqual([]);
    expect(commandHints("", {})).toEqual([]);
  });

  it("matches skills by substring", () => {
    expect(commandHints("/fig", { figma: { description: "x" } as Skill })[0])
      .toMatchObject({ insert: "/figma ", label: "/figma", hint: "beceri · x", skill: true });
    expect(commandHints("/gma", { figma: { description: "x" } as Skill }).map(h => h.insert)).toEqual(["/figma "]);
  });

  it("skips reference skills", () => {
    expect(commandHints("/f", { r: { description: "a reference: b" } as Skill }).some(h => h.skill)).toBe(false);
  });

  it("truncates the description to 70 chars and caps skills at 40, sorted", () => {
    const skills: Record<string, Skill> = {};
    for (let i = 0; i < 50; i++) skills["s" + String(i).padStart(2, "0")] = { description: "d".repeat(100) } as Skill;
    const hints = commandHints("/s", skills).filter(h => h.skill);
    expect(hints).toHaveLength(40);
    expect(hints[0].insert).toBe("/s00 ");
    expect(hints[0].hint).toBe("beceri · " + "d".repeat(70));
  });

  it("keeps the command table intact", () => {
    expect(CMDS).toHaveLength(13);
    expect(CMDS[0]).toEqual(["/yardim", "", false, "komutları listeler"]);
  });
});
