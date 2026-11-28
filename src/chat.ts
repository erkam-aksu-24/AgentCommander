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

/** Note key for the manager's /compact memory note (sanitized so project names with spaces stay valid note keys). */
export function memoryKey(project: string | null): string {
  return project ? "manager/hafiza/" + project.replace(/[^\w.-]/g, "_") : "manager/hafiza";
}

/** True when an item is visible in `project` scope: unscoped caller, unscoped item, or matching project. */
export function visibleTo(project: string | undefined, m: { project?: string }): boolean {
  return project === undefined || m.project === undefined || m.project === project;
}

/** Adds a message to state and queues a UTF-8 JSONL append for valid project messages. Unknown projects fall back to general chat. */
export function addMessage(s: State, m: { from: string; to: string; text: string; project?: string; kind?: Message["kind"] }): Message {
  const proj = hasProject(s, m.project) ? s.projects[m.project]! : undefined;
  const msg: Message = {
    id: s.nextMessageId++,
    from: m.from,
    to: m.to,
    text: m.text,
    at: new Date().toISOString(),
    ...(proj ? { project: m.project } : {}),
    ...(m.kind ? { kind: m.kind } : {})
  };
  s.messages.push(msg);
  if (proj) {
    const line = JSON.stringify({ id: msg.id, from: msg.from, to: msg.to, text: msg.text, at: msg.at, ...(msg.kind ? { kind: msg.kind } : {}) }) + "\n";
    queueAppend(chatFile(proj.path), line);
  }
  return msg;
}

/** Messages belonging to a project conversation, or to the general conversation when `project` is null. */
export function messagesFor(s: State, project: string | null): Message[] {
  return project ? s.messages.filter(m => m.project === project) : s.messages.filter(m => !m.project);
}

/** True when state already has at least one message in `project` (or general chat when null). */
export function hasMessages(s: State, project: string | null): boolean {
  return project ? s.messages.some(m => m.project === project) : s.messages.some(m => !m.project);
}

/** Unread messages for `agent` after `sinceId`, optionally scoped to `project` (plus general). */
export function unreadFor(s: State, agent: string, sinceId: number, project?: string): Message[] {
  return s.messages.filter(m => m.id > sinceId && m.from !== agent && (m.to === "all" || m.to === agent) && visibleTo(project, m));
}

/** Messages addressed to `agent`, broadcast to `"all"`, or sent by `agent`, optionally scoped to `project` (plus general). */
export function inboxFor(s: State, agent: string, project?: string): Message[] {
  return s.messages.filter(m => (m.to === "all" || m.to === agent || m.from === agent) && visibleTo(project, m));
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
  if (hasMessages(s, project.name)) return 0;
  const parsed: { origId?: number; from: string; to: string; text: string; at: string; kind?: Message["kind"] }[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    try {
      const v = JSON.parse(line) as Record<string, unknown>;
      if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
      if (typeof v.from !== "string" || typeof v.to !== "string" || typeof v.text !== "string" || typeof v.at !== "string") continue;
      parsed.push({
        origId: typeof v.id === "number" && Number.isFinite(v.id) ? v.id : undefined,
        from: v.from, to: v.to, text: v.text, at: v.at,
        ...(v.kind === "chat" ? { kind: "chat" as const } : {})
      });
    } catch { /* skip malformed line */ }
  }
  const tail = parsed.slice(-MAX_RESTORE);
  const mapped: { origId?: number; newId: number }[] = [];
  for (const m of tail) {
    const newId = s.nextMessageId++;
    mapped.push({ origId: m.origId, newId });
    s.messages.push({ id: newId, from: m.from, to: m.to, text: m.text, at: m.at, project: project.name, ...(m.kind ? { kind: m.kind } : {}) });
  }
  if (project.chatFrom !== undefined) {
    const oldFrom = project.chatFrom;
    const hit = mapped.find(r => r.origId !== undefined && r.origId >= oldFrom);
    project.chatFrom = hit ? hit.newId : s.nextMessageId;
  }
  return tail.length;
}
