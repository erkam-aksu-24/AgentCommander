import { describe, expect, it } from "vitest";
import { splitCode } from "./message";

describe("splitCode", () => {
  it("splits inline code", () => {
    expect(splitCode("a `b` c")).toEqual([{ code: false, text: "a " }, { code: true, text: "b" }, { code: false, text: " c" }]);
  });

  it("keeps an unclosed backtick as plain text", () => {
    expect(splitCode("a `b")).toEqual([{ code: false, text: "a " }, { code: false, text: "`b" }]);
  });

  it("returns plain text as one part", () => {
    expect(splitCode("hello")).toEqual([{ code: false, text: "hello" }]);
  });

  it("handles several code spans", () => {
    expect(splitCode("`a` and `b`")).toEqual([{ code: true, text: "a" }, { code: false, text: " and " }, { code: true, text: "b" }]);
  });
});
