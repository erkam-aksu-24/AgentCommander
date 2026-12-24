import { describe, expect, it } from "vitest";
import type { Leftover } from "../../../src/cleanup";
import { ageText, leftoverKey, lossSummary } from "./cleanup";

const item = (o: Partial<Leftover> = {}): Leftover => ({ project: "p", branch: "collab/a", head: "1", reason: "blocked", at: "2026-01-01T00:00:00Z", commits: 2, ...o });

describe("cleanup helpers", () => {
  it("keys a row by its tip, so a moved branch is not selected any more", () => {
    expect(leftoverKey(item())).not.toBe(leftoverKey(item({ head: "2" })));
  });
  it("shows whole days", () => {
    const at = Date.parse("2026-01-01T00:00:00Z");
    expect(ageText(item().at, at + 3_600_000)).toBe("bugün");
    expect(ageText(item().at, at + 3 * 86_400_000 + 1)).toBe("3 gün önce");
  });
  it("adds up what a removal throws away", () => {
    expect(lossSummary([item(), item({ commits: 1, dirty: true, folder: "/x" }), item({ commits: 0 })])).toEqual({ commits: 3, dirty: 1 });
  });
});
