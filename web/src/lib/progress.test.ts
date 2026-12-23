import { describe, expect, it } from "vitest";
import type { ApiState, RunGate, RunProgress } from "../api/types";
import { QUIET_MS, lastLine, progressOf, stepText } from "./progress";

const NOW = Date.parse("2026-01-01T10:10:00Z");
const st = (live: Partial<RunProgress> | null, o: { output?: string; gate?: RunGate } = {}) => ({
  now: NOW, running: [], live: live ? { 5: { phase: "run", activeAt: NOW, ...live } } : {},
  runs: [
    { id: 4, taskId: 7, kind: "worker", status: "error", output: "old", startedAt: "2026-01-01T09:00:00Z" },
    { id: 5, taskId: 7, kind: "worker", status: "running", output: "", startedAt: "2026-01-01T10:00:00Z", ...o },
  ],
}) as unknown as ApiState;

describe("lastLine", () => {
  it("skips blank lines, rules and colour codes", () => {
    expect(lastLine("")).toBe("");
    expect(lastLine("a\n\x1b[32m✓ 12 tests\x1b[0m\n\n-----\n")).toBe("✓ 12 tests");
    expect(lastLine("10%\r50%\r100%")).toBe("100%");
  });
});

describe("stepText", () => {
  it("says what a known tool does, with the file name only", () => {
    expect(stepText("→ Edit src/views/a.ts")).toBe("Dosya düzenleniyor: a.ts");
    expect(stepText("→ write C:\\p\\b.ts")).toBe("Dosya düzenleniyor: b.ts");
    expect(stepText("→ Bash npm test -- a/b")).toBe("Komut çalışıyor: npm test -- a/b");
  });
  it("leaves other lines alone", () => {
    for (const l of ["→ Task look around", "Edit src/a.ts", "→ Read"]) expect(stepText(l)).toBe(l);
  });
});

describe("progressOf", () => {
  const task = 7;
  it("is null unless a worker run is alive", () => {
    expect(progressOf(st(null), task)).toBeNull();
    expect(progressOf(st({}), 8)).toBeNull();
  });
  it("shows the phase, last line and files", () => {
    expect(progressOf(st({ phase: "prepare" }), task)).toMatchObject({ label: "Hazırlanıyor", line: "" });
    const p = progressOf(st({ files: { count: 2, add: 5, del: 1 } }, { output: "x\n→ Read a/b.ts\n" }), task)!;
    expect(p).toMatchObject({ label: "Çalışıyor", startedAt: "2026-01-01T10:00:00Z", line: "Dosya okunuyor: b.ts", files: { count: 2, add: 5, del: 1 } });
    expect(progressOf(st({ files: { count: 0, add: 0, del: 0 } }), task)!.files).toBeUndefined();
  });
  it("counts the checks", () => {
    const gate: RunGate = { status: "running", command: "npm test", steps: [], at: { step: 2, total: 3 } };
    expect(progressOf(st({ phase: "check" }, { gate }), task)).toMatchObject({ label: "Kontrol 2/3", check: { step: 2, total: 3 } });
    expect(progressOf(st({ phase: "check" }, { gate, output: "a\n\n$ npm test\n" }), task)!.line).toBe("");
    expect(progressOf(st({ phase: "check" }), task)).toMatchObject({ label: "Kontrol ediliyor" });
  });
  it("mentions silence only after three minutes, and not while preparing", () => {
    expect(progressOf(st({ activeAt: NOW - QUIET_MS + 1 }), task)!.quietMin).toBeUndefined();
    expect(progressOf(st({ activeAt: NOW - QUIET_MS - 90_000 }), task)!.quietMin).toBe(4);
    expect(progressOf(st({ phase: "prepare", activeAt: 0 }), task)!.quietMin).toBeUndefined();
  });
});
