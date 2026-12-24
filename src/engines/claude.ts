/** Claude Code headless CLI adapter (`claude -p`). */
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readManagerJson } from "../interview.js";
import type { ModelInfo } from "../store.js";
import { WORKER_DENY } from "../commands.js";
import { createClaudeStream } from "./claude-stream.js";
import { claudeJsonUsage } from "./usage.js";
import { mergeEnv, runShort, spawnBuilt } from "./spawn.js";
import type { BuiltArgs, EngineAdapter, EngineStatus, RunRequest, Spawned } from "./types.js";

const CLAUDE_BASE = ["haiku", "sonnet", "opus"] as const;
/** Effort levels accepted by `claude --effort`. */
export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
/** Claude ids: a bare alias (CLI default effort) or "<alias>-<effort>", e.g. "opus-high". */
export const CLAUDE_ALIASES: readonly string[] = CLAUDE_BASE.flatMap(a => [a, ...CLAUDE_EFFORTS.map(e => `${a}-${e}`)]);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const EFFORT_LABEL: Record<string, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max" };

/** "opus-high" -> { model: "opus", effort: "high" }; "opus" -> { model: "opus" } (no --effort flag, CLI default). */
export function splitClaude(id: string): { model: string; effort?: string } {
  const m = /^(haiku|sonnet|opus)-(low|medium|high|xhigh|max)$/.exec(id);
  return m ? { model: m[1]!, effort: m[2]! } : { model: id };
}

/** Human label for a Claude id: "opus-high" -> "Claude Opus (High)", "opus" -> "Claude Opus". */
export function claudeLabel(id: string): string {
  const { model, effort } = splitClaude(id);
  return `Claude ${cap(model)}${effort ? ` (${EFFORT_LABEL[effort]})` : ""}`;
}

export const CLAUDE_MODELS: ModelInfo[] = CLAUDE_ALIASES.map(id => ({ id, name: claudeLabel(id) }));

/** Normalizes `claude -p --output-format json` interview stdout into plain JSON text, or null if absent. */
export function normalizeClaudeInterview(stdout: string): string | null {
  const payload = readManagerJson(stdout);
  return payload != null ? JSON.stringify(payload) : null;
}

const STATUS_TIMEOUT_MS = 15_000;

/** Maps `claude auth status` (JSON on stdout) into an EngineStatus; no detail is taken from the CLI output. */
export function parseClaudeStatus(code: number | null, stdout: string, errCode?: string): EngineStatus {
  if (errCode === "ENOENT") return { state: "missing" };
  if (code !== 0) return { state: "logged-out" };
  try {
    return (JSON.parse(stdout) as { loggedIn?: unknown }).loggedIn === true ? { state: "ready" } : { state: "logged-out" };
  } catch {
    return { state: "logged-out" };
  }
}

/** CLAUDE_PATH env wins; else ~/.local/bin/claude(.exe); else rely on PATH. */
export function claudePath(): string {
  if (process.env.CLAUDE_PATH) return process.env.CLAUDE_PATH;
  const local = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return existsSync(local) ? local : "claude";
}

export const claudeEngine: EngineAdapter = {
  id: "claude",
  label: "Claude Code",
  installHint: "https://claude.com/claude-code",
  efforts: CLAUDE_EFFORTS,
  effortSep: "-",
  canManage: true,
  mcp: true,
  permissions: ["edits", "full"] as const,
  managerCommands: "enforced",
  figma: true,
  defaults: {
    levels: { 1: "haiku-low", 2: "haiku-medium", 3: "sonnet-medium", 4: "sonnet-high", 5: "opus-high", 6: "opus-xhigh" },
    manager: "sonnet"
  },

  exe: claudePath,
  split: splitClaude,
  join(model: string, effort?: string): string {
    return effort ? `${model}-${effort}` : model;
  },
  validModel(id: string): boolean {
    return CLAUDE_ALIASES.includes(id);
  },

  buildArgs(req: RunRequest): BuiltArgs {
    const { model, effort } = splitClaude(req.model);
    if (req.kind === "interview") {
      return {
        args: [
          "-p", "--model", model, ...(effort ? ["--effort", effort] : []),
          "--no-session-persistence", "--output-format", "json", "--json-schema", req.schema ?? "{}",
          "--tools", "", "--setting-sources", "", "--disable-slash-commands", "--strict-mcp-config"
        ],
        stdin: req.prompt
      };
    }
    const args = ["-p", req.prompt, "--model", model, ...(effort ? ["--effort", effort] : []), "--no-session-persistence",
      "--output-format", "stream-json", "--verbose"]; // steps show up live, and the last event reports tokens and cost
    if (req.kind === "manager") {
      const allow = [...(req.mcp?.allowTools ?? []), ...(req.managerCommands ?? []).map(c => `Bash(${c}:*)`)];
      args.push("--permission-mode", "acceptEdits");
      if (req.mcp?.configFile) args.push("--mcp-config", req.mcp.configFile, "--strict-mcp-config");
      if (allow.length) args.push("--allowedTools", ...allow);
      args.push("--disallowedTools", "PowerShell");
      if (req.addDirs.length) args.push("--add-dir", ...req.addDirs);
    } else {
      args.push(...(req.permission === "full" ? ["--dangerously-skip-permissions"] : ["--permission-mode", "acceptEdits"]));
      const commands = req.permission === "sandbox" ? req.workerCommands ?? [] : [];
      const allow = [...(req.ctx7 ? ["mcp__context7"] : []), ...commands.map(c => `Bash(${c}:*)`)];
      if (req.ctx7) args.push("--mcp-config", req.ctx7.claudeConfig, "--strict-mcp-config");
      if (allow.length) args.push("--allowedTools", ...allow);
      if (commands.length) args.push("--disallowedTools", ...WORKER_DENY.map(c => `Bash(${c}:*)`)); // a refusal wins over any allowed prefix
      if (req.addDirs.length) args.push("--add-dir", ...req.addDirs);
    }
    return { args };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? claudeEngine;
    const interview = req.kind === "interview";
    const built = self.buildArgs(req);
    const p = spawnBuilt(self.exe(), built, req.cwd, interview, false, mergeEnv(req.env, built.env));
    if (!interview) {
      const stream = createClaudeStream(req.cwd);
      p.child.stdout!.on("data", stream.stdout);
      p.child.stderr!.on("data", stream.stderr);
      p.child.stdout!.once("end", stream.end);
      return { child: p.child, read: stream.log, result: async () => stream.outcome(), outcome: stream.outcome, usage: stream.usage };
    }
    return {
      child: p.child,
      read: p.read,
      result: async () => normalizeClaudeInterview(p.stdout()),
      usage: () => claudeJsonUsage(p.stdout())
    };
  },
  async status(): Promise<EngineStatus> {
    const r = await runShort((this ?? claudeEngine).exe(), ["auth", "status"], STATUS_TIMEOUT_MS);
    return parseClaudeStatus(r.code, r.stdout, r.errCode);
  },
  loginCommand(): string[] { return ["auth", "login"]; },
  async models(): Promise<ModelInfo[]> { return [...CLAUDE_MODELS]; }
};
