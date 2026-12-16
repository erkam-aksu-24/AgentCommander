import { describe, expect, it } from "vitest";
import { isLocale, LOCALE_NAMES, LOCALES, resolveLocale } from "./index";

describe("resolveLocale", () => {
  it("uses a valid stored choice first", () => {
    expect(resolveLocale("en", "tr-TR")).toBe("en");
    expect(resolveLocale("tr", "en-US")).toBe("tr");
  });
  it("falls back to the browser language: tr* is Turkish, anything else English", () => {
    expect(resolveLocale(null, "tr-TR")).toBe("tr");
    expect(resolveLocale(null, "TR")).toBe("tr");
    expect(resolveLocale("de", "tr")).toBe("tr");
    expect(resolveLocale(null, "en-GB")).toBe("en");
    expect(resolveLocale(undefined, "de-DE")).toBe("en");
    expect(resolveLocale(null, undefined)).toBe("en");
  });
  it("knows both languages and names each in its own language", () => {
    expect(LOCALES).toEqual(["tr", "en"]);
    expect(LOCALE_NAMES).toEqual({ tr: "Türkçe", en: "English" });
    expect(isLocale("en")).toBe(true);
    expect(isLocale("fr")).toBe(false);
  });
});
