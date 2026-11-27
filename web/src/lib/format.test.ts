import { describe, expect, it } from "vitest";
import { fmtDur, hm, hms, paletteIndex } from "./format";

describe("format", () => {
  it("formats durations as m:ss and clamps negatives", () => {
    expect(fmtDur(61_000)).toBe("1:01");
    expect(fmtDur(0)).toBe("0:00");
    expect(fmtDur(600_000)).toBe("10:00");
    expect(fmtDur(-5)).toBe("0:00");
  });

  it("hashes names into a stable palette index", () => {
    expect(paletteIndex("antigravity")).toBe(paletteIndex("antigravity"));
    expect(paletteIndex("x")).toBeGreaterThanOrEqual(0);
    expect(paletteIndex("x")).toBe(0);
    for (const n of ["", "a", "claude", "dispatcher", "ağ-ajan"]) {
      const i = paletteIndex(n);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThanOrEqual(5);
    }
  });

  it("formats clock times in 24 hours (local time zone)", () => {
    const iso = new Date(2026, 0, 2, 3, 4, 5).toISOString();
    expect(hms(iso)).toBe("03:04:05");
    expect(hm(iso)).toBe("03:04");
  });
});
