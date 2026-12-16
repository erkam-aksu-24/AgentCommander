/** The manager's MCP server config: the collab server (always), Context7 and Figma (optional). */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR } from "../store.js";
import type { McpServer } from "../engines/index.js";
import { context7Server } from "../context7.js";
import { INDEX_JS, collabEnv } from "./common.js";

// Same name and url as the Figma server of Claude Code's "design" plugin, so the stored Figma login is found. Only this server is given; nothing else is opened.
export const FIGMA_SERVER = "plugin:design:figma";
export const FIGMA_TOOLS = "mcp__plugin_design_figma";

/** Writes the manager's MCP config file (claude's --mcp-config) and returns it with the same servers (for engines without a config file). */
export async function writeManagerMcpConfig(withContext7: boolean, withFigma = false, project?: string, chat = false, run?: string): Promise<{ file: string; servers: Record<string, McpServer> }> {
  const file = path.join(COLLAB_DIR, run ? `manager-mcp-${run}.json` : "manager-mcp.json"); // one file per run kind: a review must not pick up a plan's env
  const env = collabEnv({ role: "manager", agent: "manager", project, chat, run });
  const servers: Record<string, McpServer> = { collab: { command: process.execPath, args: [INDEX_JS], env } };
  if (withContext7) servers.context7 = context7Server();
  if (withFigma) servers[FIGMA_SERVER] = { type: "http", url: "https://mcp.figma.com/mcp" };
  const cfg = { mcpServers: servers };
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  await fs.writeFile(file, JSON.stringify(cfg, null, 2));
  return { file, servers };
}
