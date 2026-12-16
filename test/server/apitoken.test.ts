import { promises as fs } from "node:fs";
import { describe, expect, it } from "vitest";
import { injectToken, isNavigation, tokenMatches } from "../../src/http/apitoken.js";
import { writeManagerMcpConfig } from "../../src/dispatch/mcpconfig.js";
import { buildRunRequest } from "../../src/dispatch/spawn.js";
import { collabEnv } from "../../src/dispatch/common.js";
import { prepareAgySettings } from "../../src/sandbox.js";

// The token is read the way the browser gets it: from the page the server would send.
const token = /content="([0-9a-f]{64})"/.exec(injectToken("<html><head><title>x</title></head></html>"))![1];

describe("API token", () => {
  it("is injected right after <head>", () => {
    expect(injectToken("<!doctype html><html lang=\"tr\"><head><meta charset=\"utf-8\"></head>"))
      .toBe(`<!doctype html><html lang="tr"><head><meta name="ac-token" content="${token}"><meta charset="utf-8"></head>`);
  });
  it("matches only the exact token", () => {
    expect(tokenMatches(token)).toBe(true);
    expect(tokenMatches(undefined)).toBe(false);
    expect(tokenMatches("")).toBe(false);
    expect(tokenMatches(token.slice(1))).toBe(false);
    expect(tokenMatches(token.replace(/.$/, c => (c === "0" ? "1" : "0")))).toBe(false);
  });
  it("is handed out only for a top-level page load", () => {
    const h = (o: Record<string, string>) => (n: string) => o[n];
    expect(isNavigation(h({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }))).toBe(true);
    expect(isNavigation(h({}))).toBe(false);
    expect(isNavigation(h({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }))).toBe(false);
    expect(isNavigation(h({ "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }))).toBe(false);
  });
  it("never reaches the environment, MCP config files or agy settings that engine processes get", async () => {
    expect(JSON.stringify(process.env)).not.toContain(token);
    const { file, servers } = await writeManagerMcpConfig(true, true, "p", true, "plan");
    expect(await fs.readFile(file, "utf8")).not.toContain(token);
    expect(JSON.stringify(servers)).not.toContain(token);
    const agy = await prepareAgySettings({ sandbox: true, context7: true, full: true, worker: true });
    expect(await fs.readFile(agy!, "utf8")).not.toContain(token);
    const env = collabEnv({ role: "worker", agent: "w", project: "p" });
    const req = buildRunRequest({ model: "m", prompt: "x", cwd: ".", permission: "full", env });
    expect(JSON.stringify(req)).not.toContain(token);
  });
});
