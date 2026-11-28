/**
 * Project-scoped and general chat storage helpers.
 * All message writes and conversation filtering go through this module so chat storage can move to SQLite later.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { queueAppend, type Message, type Project, type State } from "./store.js";

export const APP_DIR = ".agentcommander";
export const LEGACY_DIR = ".collab";

const MAX_RESTORE = 200;

const hasProject = (s: State, name: string | undefined): name is string =>
  !!name && !!s.projects && Object.hasOwn(s.projects, name) && !!s.projects[name];

/** Path to a project's ROADMAP.md or REPORT.md: prefers `.agentcommander/`, falls back to `.collab/` if only legacy exists. */
export async function projectFile(projectPath: string, name: "ROADMAP.md" | "REPORT.md"): Promise<string> {
  const fresh = path.join(projectPath, APP_DIR, name);
  try { await fs.access(fresh); return fresh; } catch { /* not in new folder */ }
  const legacy = path.join(projectPath, LEGACY_DIR, name);
  try { await fs.access(legacy); return legacy; } catch { /* not in legacy folder */ }
  return fresh;
}

/** Path to a project's append-only JSONL chat archive (`<path>/.agentcommander/chat.jsonl`). */
export function chatFile(projectPath: string): string {
  return path.join(projectPath, APP_DIR, "chat.jsonl");
}

/** Adds a message to state and queues a UTF-8 JSONL append for valid project messages. Unknown projects fall back to general chat. */
export function addMessage(s: State, m: { from: string; to: string; text: string; project?: string }): Message {
  const proj = hasProject(s, m.project) ? s.projects[m.project]! : undefined;
  const msg: Message = {
    id: s.nextMessageId++,
    from: m.from,
    to: m.to,
    text: m.text,
    at: new Date().toISOString(),
    ...(proj ? { project: m.project } : {})
  };
  s.messages.push(msg);
  if (proj) {
    const line = JSON.stringify({ id: msg.id, from: msg.from, to: msg.to, text: msg.text, at: msg.at }) + "\n";
    queueAppend(chatFile(proj.path), line);
  }
  return msg;
}

/** Messages belonging to a project conversation, or to the general conversation when `project` is null. */
export function messagesFor(s: State, project: string | null): Message[] {
  return project ? s.messages.filter(m => m.project === project) : s.messages.filter(m => !m.project);
}

/** Context window for a conversation: messages with `id >= from`, where `from` is `project.chatFrom` or `settings.chatContextFrom`. */
export function chatContext(s: State, project: string | null): { messages: Message[]; from: number } {
  const from = project
    ? (hasProject(s, project) ? s.projects[project]!.chatFrom ?? 0 : 0)
    : (s.settings?.chatContextFrom ?? 0);
  return { from, messages: messagesFor(s, project).filter(m => m.id >= from) };
}

/** Advances the context boundary for a project chat or the general chat (/temizle, /compact). */
export function setChatFrom(s: State, project: string | null, id: number): void {
  if (project) {
    if (hasProject(s, project)) s.projects[project]!.chatFrom = id;
  } else {
    s.settings.chatContextFrom = id;
  }
}

/** Resolves the project for an MCP sender: valid `envProject` first, else the sender's first `in_progress` task's project, else general (`undefined`). */
export function projectForSender(s: State, agent: string, envProject?: string): string | undefined {
  const env = envProject?.trim();
  if (hasProject(s, env)) return env;
  const task = s.tasks.find(t => t.assignee === agent && t.status === "in_progress");
  return hasProject(s, task?.project) ? task!.project : undefined;
}

/** Reads non-empty lines from a project's `chat.jsonl` (`.agentcommander/` first, then `.collab/`). Returns `[]` if missing/unreadable. */
export async function readChatLines(projectPath: string): Promise<string[]> {
  for (const dir of [APP_DIR, LEGACY_DIR]) {
    try {
      const text = (await fs.readFile(path.join(projectPath, dir, "chat.jsonl"), "utf8")).replace(/^\uFEFF/, "");
      return text.split(/\r?\n/).filter(l => l.trim().length > 0);
    } catch { /* missing or unreadable */ }
  }
  return [];
}

/** Restores up to the last 200 valid messages from JSONL lines when state has no messages for `project` yet. Does not re-append to disk. */
export function restoreProjectChat(s: State, project: Project, lines: string[]): number {
  if (s.messages.some(m => m.project === project.name)) return 0;
  const parsed: { from: string; to: string; text: string; at: string }[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    try {
      const v = JSON.parse(line) as Record<string, unknown>;
      if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
      if (typeof v.from !== "string" || typeof v.to !== "string" || typeof v.text !== "string" || typeof v.at !== "string") continue;
      parsed.push({ from: v.from, to: v.to, text: v.text, at: v.at });
    } catch { /* skip malformed line */ }
  }
  const tail = parsed.slice(-MAX_RESTORE);
  for (const m of tail) {
    s.messages.push({ id: s.nextMessageId++, from: m.from, to: m.to, text: m.text, at: m.at, project: project.name });
  }
  return tail.length;
}
