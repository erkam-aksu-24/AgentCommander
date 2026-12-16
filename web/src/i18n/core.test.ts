import { describe, expect, it, vi } from "vitest";
import { createT, format, lookup, type Tree } from "./core";

const cat = {
  a: { hello: "Merhaba {name}", n: { other: "{count} görev" } },
  en: { items: { zero: "no items", one: "{count} item", other: "{count} items" } }
} satisfies Tree;

describe("i18n core", () => {
  it("looks up dotted keys and only returns leaves", () => {
    expect(lookup(cat, "a.hello")).toBe("Merhaba {name}");
    expect(lookup(cat, "a")).toBeUndefined();
    expect(lookup(cat, "a.hello.x")).toBeUndefined();
    expect(lookup(cat, "nope")).toBeUndefined();
  });
  it("interpolates params and leaves unknown placeholders", () => {
    expect(format("Merhaba {name} {x}", "tr-TR", { name: "Ali" })).toBe("Merhaba Ali {x}");
  });
  it("picks plural forms with Intl.PluralRules", () => {
    const p = cat.en.items;
    expect(format(p, "en-US", { count: 0 })).toBe("no items");
    expect(format(p, "en-US", { count: 1 })).toBe("1 item");
    expect(format(p, "en-US", { count: 3 })).toBe("3 items");
    expect(format(cat.a.n, "tr-TR", { count: 1 })).toBe("1 görev");
  });
  it("returns the key for a missing message and warns once", () => {
    const warn = vi.fn();
    const t = createT(() => cat as Tree, () => "tr-TR", warn);
    expect(t("missing.key" as never)).toBe("missing.key");
    t("missing.key" as never);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("i18n plural detection", () => {
  it("treats a group with an `other` key plus other keys as a group, not a plural", () => {
    const c = { g: { other: "Diğer", more: "Daha" } } satisfies Tree;
    expect(lookup(c, "g.other")).toBe("Diğer");
    expect(lookup(c, "g")).toBeUndefined();
  });
});
