/**
 * Project-scoped and general chat storage helpers.
 * All message writes and conversation filtering go through this module so chat storage can move to SQLite later.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Store } from "./db/api.js";
import { queueAppend } from "./db/appendQueue.js";
import type { ChatCard, Message, Project } from "./store.js";

export const APP_DIR = ".agentcommander";
export const LEGACY_DIR = ".collab";

const MAX_RESTORE = 200;

const hasProject = (st: Store, name: string | undefined): name is string =>
  !!name && !!st.projects.get(name);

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
export function addMessage(st: Store, m: { from: string; to: string; text: string; project?: string; kind?: Message["kind"]; card?: Message["card"] }): Message {
  const proj = m.project ? st.projects.get(m.project) : undefined;
  const msg = st.messages.insert({
    from: m.from,
    to: m.to,
    text: m.text,
    at: new Date().toISOString(),
    ...(proj ? { project: m.project } : {}),
    ...(m.kind ? { kind: m.kind } : {}),
    ...(m.card ? { card: m.card } : {})
  });
  if (proj) {
    const line = JSON.stringify({ id: msg.id, from: msg.from, to: msg.to, text: msg.text, at: msg.at, ...(msg.kind ? { kind: msg.kind } : {}), ...(msg.card ? { card: msg.card } : {}) }) + "\n";
    queueAppend(chatFile(proj.path), line);
  }
  return msg;
}

/** Messages belonging to a project conversation, or to the general conversation when `project` is null. */
export function messagesFor(st: Store, project: string | null): Message[] {
  return st.messages.query({ conversation: project || null });
}

/** True when state already has at least one message in `project` (or general chat when null). */
export function hasMessages(st: Store, project: string | null): boolean {
  return st.messages.query({ conversation: project || null, last: 1 }).length > 0;
}

/** Unread messages for `agent` after `sinceId`, optionally scoped to `project` (plus general). */
export function unreadFor(st: Store, agent: string, sinceId: number, project?: string): Message[] {
  return st.messages.query({
    afterId: sinceId,
    notFrom: agent,
    toAny: ["all", agent],
    ...(project !== undefined ? { visibleTo: project } : {})
  });
}

/** Messages addressed to `agent`, broadcast to `"all"`, or sent by `agent`, optionally scoped to `project` (plus general). */
export function inboxFor(st: Store, agent: string, project?: string): Message[] {
  return st.messages.query({
    involving: agent,
    ...(project !== undefined ? { visibleTo: project } : {})
  });
}

/** Context window for a conversation: messages with `id >= from`, where `from` is `project.chatFrom` or `settings.chatContextFrom`. */
export function chatContext(st: Store, project: string | null): { messages: Message[]; from: number } {
  const from = project
    ? (st.projects.get(project)?.chatFrom ?? 0)
    : (st.settings.get().chatContextFrom ?? 0);
  return { from, messages: st.messages.query({ conversation: project || null, minId: from }) };
}

/** Advances the context boundary for a project chat or the general chat (/temizle, /compact). */
export function setChatFrom(st: Store, project: string | null, id: number): void {
  if (project) {
    const p = st.projects.get(project);
    if (p) {
      p.chatFrom = id;
      st.projects.put(project, p);
    }
  } else {
    const cfg = st.settings.get();
    cfg.chatContextFrom = id;
    st.settings.set(cfg);
  }
}

/** Resolves the project for an MCP sender: valid `envProject` first, else the sender's first `in_progress` task's project, else general (`undefined`). */
export function projectForSender(st: Store, agent: string, envProject?: string): string | undefined {
  const env = envProject?.trim();
  if (hasProject(st, env)) return env;
  const task = st.tasks.list({ assignee: agent, status: "in_progress" })[0];
  return hasProject(st, task?.project) ? task!.project : undefined;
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

const isCard = (v: unknown): v is ChatCard =>
  typeof v === "object" && v !== null && ((v as { type?: unknown }).type === "questions" || (v as { type?: unknown }).type === "project");

/** Restores up to the last 200 valid messages from JSONL lines when state has no messages for `project` yet. Does not re-append to disk. */
export function restoreProjectChat(st: Store, project: Project, lines: string[]): number {
  if (hasMessages(st, project.name)) return 0;
  const parsed: { origId?: number; from: string; to: string; text: string; at: string; kind?: Message["kind"]; card?: ChatCard }[] = [];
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
        ...(v.kind === "chat" ? { kind: "chat" as const } : {}),
        ...(isCard(v.card) ? { card: v.card } : {})
      });
    } catch { /* skip malformed line */ }
  }
  const tail = parsed.slice(-MAX_RESTORE);
  const mapped: { origId?: number; newId: number }[] = [];
  for (const m of tail) {
    const msg = st.messages.insert({ from: m.from, to: m.to, text: m.text, at: m.at, project: project.name, ...(m.kind ? { kind: m.kind } : {}), ...(m.card ? { card: m.card } : {}) });
    mapped.push({ origId: m.origId, newId: msg.id });
  }
  if (project.chatFrom !== undefined) {
    const oldFrom = project.chatFrom;
    const hit = mapped.find(r => r.origId !== undefined && r.origId >= oldFrom);
    const nextFrom = hit ? hit.newId : st.messages.nextId();
    project.chatFrom = nextFrom;
    const updated = st.projects.get(project.name) ?? { ...project };
    updated.chatFrom = nextFrom;
    st.projects.put(project.name, updated);
  }
  return tail.length;
}
