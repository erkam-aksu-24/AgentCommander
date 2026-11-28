import { describe, expect, it } from "vitest";
import type { Message } from "../api/types";
import { composerPlaceholder, emptyFeedText, feedFor, feedTitle, splitCode } from "./message";

const msg = (id: number, project?: string): Message => ({
  id,
  from: "user",
  to: "manager",
  text: `m${id}`,
  at: "2026-11-28T00:00:00.000Z",
  ...(project ? { project } : {}),
});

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

describe("feedFor", () => {
  it("filters general messages when project is empty", () => {
    const messages = [msg(1), msg(2, "alpha"), msg(3), msg(4, "beta")];
    expect(feedFor(messages, "").map(m => m.id)).toEqual([1, 3]);
  });

  it("filters messages for the selected project", () => {
    const messages = [msg(1), msg(2, "alpha"), msg(3, "beta"), msg(4, "alpha")];
    expect(feedFor(messages, "alpha").map(m => m.id)).toEqual([2, 4]);
  });

  it("returns at most the last 200 matching messages", () => {
    const messages = Array.from({ length: 250 }, (_, i) => msg(i + 1, "alpha"));
    const out = feedFor(messages, "alpha");
    expect(out).toHaveLength(200);
    expect(out[0].id).toBe(51);
    expect(out[199].id).toBe(250);
  });
});

describe("feedTitle", () => {
  it("returns default title for general chat", () => {
    expect(feedTitle("")).toBe("Mesaj Akışı");
  });

  it("appends project name when selected", () => {
    expect(feedTitle("alpha")).toBe("Mesaj Akışı · alpha");
  });
});

describe("composerPlaceholder", () => {
  it("returns default placeholder for general chat", () => {
    expect(composerPlaceholder("")).toBe("Üst ajana yazın…");
  });

  it("returns project placeholder when selected", () => {
    expect(composerPlaceholder("alpha")).toBe("alpha projesine yaz…");
  });
});

describe("emptyFeedText", () => {
  it("returns default empty text for general chat", () => {
    expect(emptyFeedText("")).toBe("Henüz mesaj yok. Üst ajan plan ve inceleme sonuçlarını buraya yazar.");
  });

  it("returns project empty text when selected", () => {
    expect(emptyFeedText("alpha")).toBe("Bu projenin konuşması henüz boş.");
  });
});
