/** Claude Code headless CLI adapter (`claude -p`). */
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelInfo } from "../store.js";
import { spawnBuilt } from "./spawn.js";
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

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function lastBalancedJson(text: string): unknown {
  let last: unknown = null;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    if (text.indexOf("}", i) < 0) break;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try { last = JSON.parse(text.slice(i, j + 1)); i = j; } catch { /* not JSON */ }
        break;
      }
    }
  }
  return last;
}

function unwrapClaudeEnvelope(v: unknown): unknown {
  if (!isRecord(v)) return null;
  if (v.structured_output != null) return v.structured_output;
  if (typeof v.result === "string") {
    const s = v.result.trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch { return lastBalancedJson(s); }
  }
  if (v.type === "result") return null;
  return v;
}

/** Normalizes `claude -p --output-format json` interview stdout into plain JSON text, or null if absent. */
export function normalizeClaudeInterview(stdout: string): string | null {
  const raw = stdout.trim();
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { parsed = lastBalancedJson(raw); }
  const payload = unwrapClaudeEnvelope(parsed);
  return payload != null ? JSON.stringify(payload) : null;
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
    const args = ["-p", req.prompt, "--model", model, ...(effort ? ["--effort", effort] : []), "--no-session-persistence", "--output-format", "text"];
    if (req.kind === "manager") {
      const allow = [...(req.mcp?.allowTools ?? []), ...(req.managerCommands ?? []).map(c => `Bash(${c}:*)`)];
      args.push("--permission-mode", "acceptEdits");
      if (req.mcp?.configFile) args.push("--mcp-config", req.mcp.configFile, "--strict-mcp-config");
      if (allow.length) args.push("--allowedTools", ...allow);
      args.push("--disallowedTools", "PowerShell");
      if (req.addDirs.length) args.push("--add-dir", ...req.addDirs);
    } else {
      args.push(...(req.permission === "full" ? ["--dangerously-skip-permissions"] : ["--permission-mode", "acceptEdits"]));
      if (req.ctx7) args.push("--mcp-config", req.ctx7.claudeConfig, "--strict-mcp-config", "--allowedTools", "mcp__context7");
      if (req.addDirs.length) args.push("--add-dir", ...req.addDirs);
    }
    return { args };
  },

  run(req: RunRequest): Spawned {
    const self = this ?? claudeEngine;
    const interview = req.kind === "interview";
    const p = spawnBuilt(self.exe(), self.buildArgs(req), req.cwd, interview);
    return {
      child: p.child,
      read: p.read,
      result: async () => (interview ? normalizeClaudeInterview(p.stdout()) : p.read())
    };
  },
  async status(): Promise<EngineStatus> { throw new Error("not implemented"); },
  loginCommand(): string[] { throw new Error("not implemented"); },
  async models(): Promise<ModelInfo[]> { return [...CLAUDE_MODELS]; }
};
