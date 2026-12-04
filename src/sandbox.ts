/**
 * Antigravity terminal sandbox rules for workers (permission "sandbox").
 * The sandbox starts with NO network and, on Windows, hides most of the user profile (NuGet, npm and dotnet caches, AppData\Roaming...).
 * That is why builds and package restores kept failing. We hand every agy worker a session-only settings file
 * (--settings, never saved) with allow rules: read_url(host) opens an outbound host, read_file(path) / write_file(path) mount a folder.
 * Users can add their own rules (Settings.sandboxAllow) from the dashboard.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { COLLAB_DIR } from "./store.js";

/** Package registries and toolchain hosts a build normally needs. Nothing else is opened by default. */
export const SANDBOX_HOSTS = [
  "api.nuget.org", "www.nuget.org", "globalcdn.nuget.org", "nuget.org",
  "registry.npmjs.org", "registry.yarnpkg.com",
  "pypi.org", "files.pythonhosted.org",
  "proxy.golang.org", "sum.golang.org",
  "crates.io", "static.crates.io", "index.crates.io"
];

export function defaultSandboxRules(): string[] {
  const home = os.homedir();
  const roaming = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const w = (p: string) => `write_file(${p})`;
  const r = (p: string) => `read_file(${p})`;
  return [
    ...SANDBOX_HOSTS.map(h => `read_url(${h})`),
    // .NET / NuGet
    w(path.join(home, ".nuget")), w(path.join(home, ".dotnet")), w(path.join(home, ".templateengine")), r(path.join(roaming, "NuGet")), w(path.join(local, "NuGet")),
    // npm / node
    r(path.join(roaming, "npm")), w(path.join(local, "npm-cache")), w(path.join(home, ".npm"))
  ];
}

/**
 * Folder the sandboxed terminal starts in. Findings from testing (Windows, headless agy --sandbox):
 *  - the terminal's working directory and every --add-dir folder are mounted READ-ONLY, so dotnet build, npm install and git commit failed there;
 *  - a folder granted by a write_file(path) rule IS writable (and the agent's own file tools can reach it too), but only if it is not the cwd.
 * So in sandbox mode the worker starts in this neutral folder and gets its real work folders through rules, with no --add-dir.
 */
export async function neutralCwd(): Promise<string> {
  const dir = path.join(COLLAB_DIR, "work", "sandbox-cwd");
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Writes the per-run agy settings file and returns its path, or undefined when nothing needs to be granted or denied.
 * File names are split by highest-priority kind (interview > manager > full > sandbox > worker > session) so concurrent runs do not collide.
 */
export async function prepareAgySettings(o: {
  sandbox: boolean;
  context7: boolean;
  full?: boolean;
  manager?: boolean;
  interview?: boolean;
  worker?: boolean;
  extra?: string[];
}): Promise<string | undefined> {
  if (!o.sandbox && !o.context7 && !o.full && !o.manager && !o.interview && !o.worker) return undefined;
  const allow = [
    ...(o.manager && !o.interview ? ["mcp(collab/*)"] : []),
    ...(o.context7 ? ["mcp(context7/*)"] : []),
    ...(o.sandbox ? [...defaultSandboxRules(), ...(o.extra ?? []).map(x => x.trim()).filter(Boolean)] : [])
  ];
  const deny = o.interview
    ? ["write_file(*)", "command(*)", "mcp(collab/*)"]
    : (o.full || o.worker) && !o.manager
      ? ["mcp(collab/*)"]
      : [];
  const permissions: { allow?: string[]; deny?: string[] } = {};
  if (allow.length) permissions.allow = allow;
  if (deny.length) permissions.deny = deny;
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  const kind = o.interview ? "interview" : o.manager ? "manager" : o.full ? "full" : o.sandbox ? "sandbox" : o.worker ? "worker" : "session";
  const file = path.join(COLLAB_DIR, `agy-${kind}-settings.json`);
  await fs.writeFile(file, JSON.stringify({ permissions }, null, 2));
  return file;
}
