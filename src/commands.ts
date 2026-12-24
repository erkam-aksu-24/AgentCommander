/**
 * Commands a worker may run in "sandbox" mode on an engine that has no OS sandbox (Claude, OpenCode). There the engine's own permission
 * check is the only limit, so it gets a list of command prefixes; everything else stays refused. Pure: the panel imports it too.
 * Not a security boundary: `npm test` runs whatever code the worker wrote, with the user's own rights.
 */

export const WORKER_COMMANDS_MAX = 40;
export const WORKER_COMMAND_LEN = 60;

/** Never allowed from the list, even when a broader entry such as "git" would cover them: they publish work or change shared settings. */
export const WORKER_DENY: readonly string[] = [
  "git push", "git remote", "git config", "git worktree",
  "npm publish", "pnpm publish", "yarn publish", "yarn npm publish", "bun publish", "cargo publish", "dotnet nuget push"
];

/** Starting one of these allows every command there is, so the list would mean nothing. */
const SHELLS = new Set(["bash", "sh", "zsh", "fish", "dash", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe", "sudo", "su", "env", "xargs", "eval", "exec", "command", "start", "wsl", "ssh"]);

/** Words of letters, digits and . _ : / = @ + -, separated by one space: no shell operators, quotes, wildcards or brackets. */
const COMMAND_RE = /^[\w.][\w.:/=@+-]*(?: [\w.:/=@+-]+)*$/;

/** One-click sets for the settings page. */
export const WORKER_PRESETS: readonly { id: string; label: string; commands: readonly string[] }[] = [
  { id: "git", label: "Git", commands: ["git status", "git diff", "git log", "git show"] },
  { id: "node", label: "Node.js", commands: ["npm ci", "npm install", "npm test", "npm run"] },
  { id: "dotnet", label: ".NET", commands: ["dotnet restore", "dotnet build", "dotnet test"] },
  { id: "python", label: "Python", commands: ["pytest", "ruff", "mypy"] },
  { id: "go", label: "Go", commands: ["go build", "go test", "go vet"] },
  { id: "rust", label: "Rust", commands: ["cargo build", "cargo test", "cargo check", "cargo clippy"] }
];

export type CommandProblem = "form" | "shell" | "denied" | "count";

/** Normalises the panel's input: trims, folds spaces, drops blanks and duplicates. Returns the first problem instead when there is one. */
export function parseWorkerCommands(raw: unknown): string[] | { problem: CommandProblem; command: string } {
  if (!Array.isArray(raw)) return { problem: "form", command: "" };
  const list: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string") return { problem: "form", command: "" };
    const command = x.trim().replace(/ +/g, " ");
    if (!command) continue;
    if (command.length > WORKER_COMMAND_LEN || !COMMAND_RE.test(command)) return { problem: "form", command: command.slice(0, WORKER_COMMAND_LEN) };
    if (SHELLS.has(command.split(" ")[0]!.toLowerCase())) return { problem: "shell", command };
    if (WORKER_DENY.some(d => command === d || command.startsWith(`${d} `))) return { problem: "denied", command };
    if (!list.includes(command)) list.push(command);
  }
  return list.length > WORKER_COMMANDS_MAX ? { problem: "count", command: "" } : list;
}
