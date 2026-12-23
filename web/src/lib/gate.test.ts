import { describe, expect, it } from "vitest";
import type { ApiState, Project, RunGate, Task } from "../api/types";
import { taskGate } from "./board";
import { gateCommands, gateDraft } from "./projects";

const task = { id: 7 } as Task;
const st = (gates: (RunGate | undefined)[], running: number[] = []) => ({
  running, runs: gates.map((gate, i) => ({ id: i + 1, taskId: 7, kind: "worker", status: running.includes(i + 1) ? "running" : "ok", ...(gate ? { gate } : {}) })),
}) as unknown as ApiState;

describe("taskGate", () => {
  it("shows the newest worker run only", () => {
    const failed: RunGate = { status: "failed", command: "npm test", steps: [] };
    expect(taskGate(st([undefined]), task)).toBeNull();
    expect(taskGate(st([failed]), task)).toEqual({ cls: "bad", label: "Kontrol geçmedi: npm test" });
    expect(taskGate(st([failed, undefined]), task)).toBeNull();
    expect(taskGate(st([failed, { status: "passed", steps: [] }]), task)?.cls).toBe("ok");
    expect(taskGate(st([{ status: "error", steps: [] }]), task)?.cls).toBe("warn");
  });
  it("shows a running check only while its run is alive", () => {
    const g: RunGate = { status: "running", command: "npm run lint", steps: [] };
    expect(taskGate(st([g], [1]), task)?.label).toBe("Kontrol ediliyor: npm run lint");
    expect(taskGate(st([g]), task)).toBeNull();
  });
});

describe("checks form", () => {
  it("converts between commands and lines", () => {
    expect(gateDraft({} as Project)).toEqual({ enabled: false, text: "" });
    expect(gateDraft({ gate: { enabled: true, commands: ["a", "b"] } } as Project)).toEqual({ enabled: true, text: "a\nb" });
    expect(gateCommands(" a \n\n b")).toEqual(["a", "b"]);
  });
});
