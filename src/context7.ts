/**
 * Context7 (up-to-date library docs) for every agent. Hosted MCP server https://mcp.context7.com/mcp, tools: resolve-library-id, query-docs.
 *  - Claude workers / manager: an HTTP MCP config file + `--allowedTools mcp__context7`.
 *  - agy workers: the server is registered once with `agy mcp add` (enabled/disabled with the Takım switch) and each run gets a
 *    session-only `--settings` file with the allow rule mcp(context7/*), so the user's global agy permissions stay untouched.
 * Optional CONTEXT7_API_KEY (env) raises Context7's rate limits; it is sent only as a bearer header.
 */
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR } from "./store.js";
import { agyPath } from "./engines/agy.js";
import type { McpServer } from "./engines/types.js";
import { t } from "./i18n/index.js";

export const CONTEXT7_URL = "https://mcp.context7.com/mcp";
export const CONTEXT7_PROMPT =
  "Context7 is available (tools resolve-library-id, then query-docs). Before writing code against a library or framework API you are not certain about, look it up there instead of relying on memory — versions and APIs change. Keep lookups short and targeted.";

const apiKey = () => process.env.CONTEXT7_API_KEY?.trim() || undefined;

/** MCP server entry in Claude Code's config format. */
export function context7Server(): McpServer {
  const key = apiKey();
  return { type: "http", url: CONTEXT7_URL, ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}) };
}

export interface Ctx7Files { claudeConfig: string; agySettings: string }

export async function prepareContext7Files(): Promise<Ctx7Files> {
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  const claudeConfig = path.join(COLLAB_DIR, "context7-mcp.json");
  const agySettings = path.join(COLLAB_DIR, "agy-session-settings.json");
  await fs.writeFile(claudeConfig, JSON.stringify({ mcpServers: { context7: context7Server() } }, null, 2));
  await fs.writeFile(agySettings, JSON.stringify({ permissions: { allow: ["mcp(context7/*)"] } }, null, 2));
  return { claudeConfig, agySettings };
}

function agy(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise(resolve =>
    execFile(agyPath(), args, { timeout: 30_000, windowsHide: true, maxBuffer: 500_000 }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: `${stdout}\n${stderr}`.trim() })));
}

/** Registers (or enables) / disables the context7 server in the Antigravity CLI's own MCP list. */
export async function ensureAgyContext7(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const list = await agy(["mcp", "list"]);
  if (!list.ok) return { ok: false, error: t("http.context7.agyListFailed", { out: list.out.slice(0, 200) }) };
  const has = /^context7\s/m.test(list.out);
  if (!enabled) {
    if (!has) return { ok: true };
    const r = await agy(["mcp", "disable", "context7"]);
    return r.ok ? { ok: true } : { ok: false, error: t("http.context7.agyDisableFailed", { out: r.out.slice(0, 200) }) };
  }
  const key = apiKey();
  const r = has ? await agy(["mcp", "enable", "context7"]) : await agy(["mcp", "add", ...(key ? ["--header", `Authorization: Bearer ${key}`] : []), "context7", CONTEXT7_URL]);
  return r.ok ? { ok: true } : { ok: false, error: t("http.context7.agyAddFailed", { out: r.out.slice(0, 200) }) };
}
