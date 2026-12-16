import { describe, expect, it } from "vitest";
import { applyThemePref, parseThemePref, readThemePref, resolveTheme, themeAttr, THEME_KEY } from "./theme";

function memStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
function fakeRoot() {
  const a = new Map<string, string>();
  return { setAttribute: (k: string, v: string) => void a.set(k, v), removeAttribute: (k: string) => void a.delete(k), a } as unknown as HTMLElement & { a: Map<string, string> };
}

describe("theme", () => {
  it("parses stored values, defaulting to system", () => {
    expect(parseThemePref("dark")).toBe("dark");
    expect(parseThemePref("light")).toBe("light");
    for (const v of ["system", "", "blue", null, undefined, 3]) expect(parseThemePref(v)).toBe("system");
  });
  it("resolves the shown theme", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
  });
  it("maps preference to the data-theme attribute", () => {
    expect(themeAttr("system")).toBeNull();
    expect(themeAttr("light")).toBe("light");
  });
  it("reads from storage and survives a throwing store", () => {
    expect(readThemePref(memStore({ [THEME_KEY]: "light" }))).toBe("light");
    expect(readThemePref(memStore())).toBe("system");
    expect(readThemePref({ getItem: () => { throw new Error("denied"); }, setItem() {}, removeItem() {} })).toBe("system");
  });
  it("applies and persists a preference", () => {
    const root = fakeRoot(); const store = memStore();
    applyThemePref("light", root, store);
    expect(root.a.get("data-theme")).toBe("light");
    expect(store.m.get(THEME_KEY)).toBe("light");
    applyThemePref("system", root, store);
    expect(root.a.has("data-theme")).toBe(false);
    expect(store.m.has(THEME_KEY)).toBe(false);
  });
});
