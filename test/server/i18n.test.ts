import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("i18n core copies", () => {
  it("server and web core.ts stay identical (apart from the server note)", () => {
    const web = readFileSync("web/src/i18n/core.ts", "utf8");
    const srv = readFileSync("src/i18n/core.ts", "utf8").split("\n").filter(l => !l.includes("Server copy of web/src/i18n/core.ts")).join("\n");
    expect(srv).toBe(web);
  });
});
