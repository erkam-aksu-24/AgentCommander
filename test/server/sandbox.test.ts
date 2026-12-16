import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultSandboxRules, neutralCwd, prepareAgySettings, SANDBOX_HOSTS } from "../../src/sandbox.js";
import { COLLAB_DIR } from "../../src/store.js";

const read = async (file: string | undefined) => JSON.parse(await fs.readFile(file!, "utf8")) as { permissions: { allow?: string[]; deny?: string[] } };

describe("defaultSandboxRules", () => {
  const rules = defaultSandboxRules();
  it("opens every registry host read-only via read_url", () => {
    for (const h of SANDBOX_HOSTS) expect(rules).toContain(`read_url(${h})`);
  });
  it("mounts toolchain caches", () => {
    expect(rules.some(r => r.startsWith("write_file(") && r.includes(".nuget"))).toBe(true);
    expect(rules.some(r => r.startsWith("write_file(") && r.includes(".npm"))).toBe(true);
    expect(rules.some(r => r.startsWith("read_file(") && r.includes("NuGet"))).toBe(true);
  });
  it("only contains well-formed rules", () => {
    for (const r of rules) expect(r).toMatch(/^(read_url|read_file|write_file)\(.+\)$/);
  });
});

describe("COLLAB_DIR in tests", () => {
  it("is a throwaway folder", () => {
    expect(COLLAB_DIR).toContain("agentcommander-vitest-");
  });
});

describe("neutralCwd", () => {
  it("creates the folder under COLLAB_DIR/work", async () => {
    const dir = await neutralCwd();
    expect(dir).toBe(path.join(COLLAB_DIR, "work", "sandbox-cwd"));
    expect((await fs.stat(dir)).isDirectory()).toBe(true);
  });
});

describe("prepareAgySettings", () => {
  it("returns undefined when nothing is requested", async () => {
    expect(await prepareAgySettings({ sandbox: false, context7: false })).toBeUndefined();
  });

  it("sandbox: default rules plus trimmed extras, no deny", async () => {
    const file = await prepareAgySettings({ sandbox: true, context7: false, extra: [" read_file(C:\\x) ", "  "] });
    expect(path.basename(file!)).toBe("agy-sandbox-settings.json");
    const { permissions } = await read(file);
    expect(permissions.allow).toContain("read_url(registry.npmjs.org)");
    expect(permissions.allow).toContain("read_file(C:\\x)");
    expect(permissions.allow).not.toContain("");
    expect(permissions.deny).toBeUndefined();
  });

  it("context7 allows its MCP", async () => {
    const { permissions } = await read(await prepareAgySettings({ sandbox: false, context7: true }));
    expect(permissions.allow).toEqual(["mcp(context7/*)"]);
  });

  it("worker / full runs cannot use the collab MCP", async () => {
    expect((await read(await prepareAgySettings({ sandbox: false, context7: false, worker: true }))).permissions.deny).toEqual(["mcp(collab/*)"]);
    const full = await prepareAgySettings({ sandbox: false, context7: false, full: true });
    expect(path.basename(full!)).toBe("agy-full-settings.json");
    expect((await read(full)).permissions.deny).toEqual(["mcp(collab/*)"]);
  });

  it("manager gets the collab MCP and no deny", async () => {
    const file = await prepareAgySettings({ sandbox: false, context7: false, manager: true, full: true });
    expect(path.basename(file!)).toBe("agy-manager-settings.json");
    const { permissions } = await read(file);
    expect(permissions.allow).toContain("mcp(collab/*)");
    expect(permissions.deny).toBeUndefined();
  });

  it("interview is read-only and has no collab MCP, even for a manager", async () => {
    const file = await prepareAgySettings({ sandbox: false, context7: false, manager: true, interview: true });
    expect(path.basename(file!)).toBe("agy-interview-settings.json");
    const { permissions } = await read(file);
    expect(permissions.allow).toBeUndefined();
    expect(permissions.deny).toEqual(["write_file(*)", "command(*)", "mcp(collab/*)"]);
  });
});
