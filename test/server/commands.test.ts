import { describe, expect, it } from "vitest";
import { WORKER_COMMANDS_MAX, WORKER_DENY, WORKER_PRESETS, parseWorkerCommands } from "../../src/commands.js";
import { claudeEngine } from "../../src/engines/claude.js";
import { opencodeConfig } from "../../src/engines/opencode.js";
import type { RunRequest } from "../../src/engines/types.js";

const problem = (x: unknown) => { const r = parseWorkerCommands(x); return Array.isArray(r) ? null : r.problem; };

describe("parseWorkerCommands", () => {
  it("trims, folds spaces and drops blanks and duplicates", () => {
    expect(parseWorkerCommands([" npm  test ", "", "npm test", "npm run test:unit"])).toEqual(["npm test", "npm run test:unit"]);
  });
  it("refuses anything a shell or the engines' patterns would read as more than words", () => {
    for (const x of ["npm test && rm -rf /", "a;b", "a|b", "$(id)", "`id`", "npm *", "a(b)", "a,b", "a\nb", "a\tb", "echo 'x'", "a > b", "-rf", "x".repeat(61)]) expect(problem([x])).toBe("form");
    for (const x of [undefined, "npm test", [1]]) expect(problem(x)).toBe("form");
  });
  it("refuses shells and wrappers, publishing, and too long a list", () => {
    for (const x of ["bash", "bash -c", "PowerShell", "sudo npm", "env", "xargs npm"]) expect(problem([x])).toBe("shell");
    for (const x of ["git push", "git push origin", "npm publish"]) expect(problem([x])).toBe("denied");
    expect(parseWorkerCommands(["git pushx"])).toEqual(["git pushx"]);
    expect(problem(Array.from({ length: WORKER_COMMANDS_MAX + 1 }, (_, i) => `c${i}`))).toBe("count");
  });
  it("accepts every preset as it is", () => {
    for (const p of WORKER_PRESETS) expect(parseWorkerCommands(p.commands)).toEqual(p.commands);
  });
});

describe("worker commands in the engines", () => {
  const req = (o: Partial<RunRequest> = {}): RunRequest => ({ kind: "worker", model: "sonnet", prompt: "p", cwd: "/w", permission: "sandbox", addDirs: [], ...o });
  const values = (args: string[], flag: string) => { const i = args.indexOf(flag); if (i < 0) return null; const rest = args.slice(i + 1); const end = rest.findIndex(a => a.startsWith("--")); return end < 0 ? rest : rest.slice(0, end); };

  it("claude: allows the prefixes next to Context7 and always refuses publishing", () => {
    const args = claudeEngine.buildArgs(req({ workerCommands: ["npm test", "git"], ctx7: { claudeConfig: "c.json", agySettings: "a.json" }, addDirs: ["/x"] })).args;
    expect(values(args, "--allowedTools")).toEqual(["mcp__context7", "Bash(npm test:*)", "Bash(git:*)"]);
    expect(values(args, "--disallowedTools")).toEqual(WORKER_DENY.map(c => `Bash(${c}:*)`));
    expect(args.filter(a => a === "--allowedTools")).toHaveLength(1);
    expect(args).toContain("acceptEdits");
  });
  it("opencode: the refusals come last, because its last matching rule wins", () => {
    const bash = (opencodeConfig(req({ workerCommands: ["git"] })).permission as { bash: Record<string, string> }).bash;
    expect(bash["*"]).toBe("deny");
    expect(bash["git *"]).toBe("allow");
    expect(bash["git push *"]).toBe("deny");
    const keys = Object.keys(bash);
    expect(keys.indexOf("git push *")).toBeGreaterThan(keys.indexOf("git *"));
  });
  it("changes nothing without a list or outside sandbox mode", () => {
    for (const o of [{}, { workerCommands: [] }, { permission: "edits" as const, workerCommands: ["npm test"] }]) {
      expect(values(claudeEngine.buildArgs(req(o)).args, "--allowedTools")).toBeNull();
      expect((opencodeConfig(req(o)).permission as { bash: unknown }).bash).toBe("deny");
    }
    expect(claudeEngine.buildArgs(req({ permission: "full", workerCommands: ["npm test"] })).args).not.toContain("--allowedTools");
  });
});
