import { describe, expect, it } from "vitest";
import { VIEWS, parseViewHash } from "./views";

describe("views", () => {
  it("parses known view hashes", () => {
    expect(parseViewHash("#team")).toBe("team");
    expect(parseViewHash("#board")).toBe("board");
    expect(parseViewHash("#settings")).toBe("settings");
  });

  it("rejects empty and unknown hashes", () => {
    expect(parseViewHash("")).toBeNull();
    expect(parseViewHash("#main")).toBeNull();
  });

  it("keeps the order of the old UI", () => {
    expect(VIEWS.map(v => v.id)).toEqual(["board", "live", "projects", "memory", "teams", "team", "skills", "usage"]);
    expect(VIEWS[0]).toEqual({ id: "board", label: "Pano", title: "Görev panosu" });
  });
});
