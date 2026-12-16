import { describe, expect, it } from "vitest";
import { micFix, micFixFor, micPunct } from "./textfix";

describe("micFix", () => {
  it("maps spoken English terms back", () => {
    expect(micFix("komit at")).toBe("commit at");
    expect(micFix("puş et")).toBe("push et");
    expect(micFix("paypayn")).toBe("pipeline");
  });

  it("allows 2 edits for 7+ letters, none below 6", () => {
    expect(micFix("pipelin")).toBe("pipeline");
    expect(micFix("tast")).toBe("tast");
  });
});

describe("micPunct", () => {
  it("turns spoken punctuation into symbols", () => {
    expect(micPunct("merhaba virgül nasılsın soru işareti iyi misin")).toBe("merhaba, nasılsın? İyi misin");
    expect(micPunct("tırnak aç merhaba tırnak kapat")).toBe('"merhaba"');
    expect(micPunct("iki nokta üst üste liste")).toBe(": liste");
    expect(micPunct("bitti nokta")).toBe("bitti.");
  });
});

describe("micFixFor", () => {
  it("applies the Turkish corrections only for Turkish", () => {
    expect(micFixFor("komit at nokta", "tr")).toBe(micFix("komit at nokta"));
    expect(micFixFor("komit at nokta", "en")).toBe("komit at nokta");
  });
});
