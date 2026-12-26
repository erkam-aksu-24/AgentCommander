/** Manager chat: the user wrote to the manager and nobody answered yet → one manager run replies (and acts). Allowed while paused. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type Message } from "../store.js";
import { addMessage, chatContext, messagesFor, setChatFrom } from "../chat.js";
import { read, write } from "../db/tx.js";
import { memorySettings } from "../memory-config.js";
import { activeProjects, isArchived, onHold } from "../projects.js";
import { takeSummaryNotes } from "../memory.js";
import { getEngine } from "../engines/index.js";
import { chatPrompt, invokedSkillsBlock, figmaBlock, skillFolderBlock } from "../prompts.js";
import { loadSkillsForManager, skillDir, readSkillContent } from "../skills.js";
import { insertManagerRun, managerMemory } from "./common.js";
import { afterManagerGit } from "./housekeeping.js";
import { buildOrFail, executeManager } from "./manager-runner.js";
import { chatAttempts, managerBackingOff, withManagerSlot } from "./state.js";
import { t } from "../i18n/index.js";

// Chat context: enough earlier messages for a longer conversation (an idea, the manager's questions, the answers, a project proposal).
const CHAT_RECENT = 30;
const CHAT_RECENT_CHARS = 2000;
const CHAT_PENDING_CHARS = 8000;

/** Builds the manager chat reply text when the manager did not call collab_send_message. */
export function chatReplyText(ok: boolean, out: string, tries: number): string {
  const trimmed = out.trim();
  if (ok && trimmed.length > 0) return trimmed.slice(-1500);
  if (!ok && trimmed.startsWith(t("dispatch.prepError", { error: "" }).trimEnd())) {
    return trimmed.split(/\r?\n/, 1)[0]!.trim().slice(0, 300);
  }
  return tries + 1 >= 2 ? t("chat.noReply") : t("chat.noReplyRetry");
}

/** The user wrote to the manager and nobody answered yet: run the manager once to reply (and act). */
export function maybeStartChat(): Promise<void> {
  if (managerBackingOff()) return Promise.resolve();
  return withManagerSlot(() => undefined, handOff => maybeStartChatWithSlot(handOff));
}

async function maybeStartChatWithSlot(handOff: () => () => void) {
  const fmtCap = (cap: number) => (m: { at: string; from: string; text: string }) => "[" + m.at.slice(0, 16).replace("T", " ") + "] " + m.from + ": " + m.text.slice(0, cap);
  const fmt = fmtCap(CHAT_PENDING_CHARS);
  const picked = await read(st => {
    const humans = new Set(Object.entries(st.agents.all()).filter(([, a]) => a.role === "human").map(([n]) => n));
    const projects = st.projects.all();
    const settings = st.settings.get();
    const active = activeProjects(projects); // an archived conversation is answered once it is restored
    const convKeys: (string | null)[] = [null, ...Object.keys(active)];
    let best: { proj: string | null; pend: Message[]; newest: number; oldest: number; tries: number } | null = null;
    for (const key of convKeys) {
      const lastReply = st.messages.query({ conversation: key, from: "manager", kind: "chat", last: 1 })[0]?.id ?? 0;
      const from = key ? (projects[key]?.chatFrom ?? 0) : (settings.chatContextFrom ?? 0);
      const pend = st.messages
        .query({ conversation: key, toAny: ["manager"], afterId: Math.max(lastReply, from - 1) })
        .filter(m => humans.has(m.from));
      if (!pend.length) continue;
      const newest = pend[pend.length - 1]!.id;
      const tries = chatAttempts.get(newest) ?? 0;
      if (tries >= 2) continue;
      const oldest = pend[0]!.id;
      if (!best || oldest < best.oldest) best = { proj: key, pend, newest, oldest, tries };
    }
    if (!best) return null;
    const { proj, pend, newest, tries } = best;
    const pendIds = new Set(pend.map(m => m.id));
    const recent = chatContext(st, proj).messages.filter(m => m.id <= newest && !pendIds.has(m.id)).slice(-CHAT_RECENT).map(fmtCap(CHAT_RECENT_CHARS));
    // the general conversation is told nothing about archived projects
    const allTeams = Object.fromEntries(Object.entries(st.teams.all()).filter(([, t]) => !isArchived(projects, t.project)));
    const skills = st.skills.all();
    return {
      proj,
      pend,
      newest,
      tries,
      recent,
      settings,
      projects: active,
      tasks: proj ? st.tasks.list({ project: proj }) : st.tasks.list().filter(t => !isArchived(projects, t.project)),
      teams: proj ? Object.fromEntries(Object.entries(allTeams).filter(([, t]) => !t.project || t.project === proj)) : allTeams,
      skills,
      memory: managerMemory(st, proj, pend.map(m => m.text).join("\n"), [...pend.map(m => m.text), ...recent].join("\n"))
    };
  });
  if (!picked) return;
  const { proj, pend, newest, tries, recent, settings, projects, tasks: promptTasks, teams: promptTeams, skills: allSkills, memory } = picked;
  chatAttempts.set(newest, tries + 1);
  let cwd: string;
  let dirs: string[];
  if (proj) {
    const p = projects[proj]!;
    let exists = false;
    try { await fs.access(p.path); exists = true; } catch { /* missing */ }
    cwd = exists ? p.path : COLLAB_DIR;
    dirs = [...new Set([...(exists ? [p.path] : []), path.join(COLLAB_DIR, "worktrees")])].filter(d => d !== cwd);
  } else {
    const projs = Object.values(projects);
    cwd = projs.length === 1 ? projs[0]!.path : COLLAB_DIR;
    dirs = [...new Set([...projs.map(p => p.path), path.join(COLLAB_DIR, "worktrees")])].filter(d => d !== cwd);
  }
  // archiving or removing the project may land between the read above and this insert
  const run = await write("manager", "manager", st => onHold(st.projects.all(), proj) ? null : insertManagerRun(st, { kind: "chat", project: proj, workdir: cwd }));
  if (!run) { chatAttempts.set(newest, tries); return; }
  // the user gets the same reply as for a run that could not start (chatReplyText), instead of a record left "running"
  const prompt = await buildOrFail(run.id, async () => {
    // a message that starts with /<skill-name> invokes that library skill: its text goes into this run's prompt (within a budget)
    const invoked: { name: string; content: string }[] = [];
    const byLower = new Map(Object.keys(allSkills).map(n => [n.toLowerCase(), n]));
    let budget = 12_000;
    for (const m of pend) {
      const mm = /^\/(\S+)/.exec(m.text.trim());
      const real = mm ? byLower.get(mm[1]!.toLowerCase()) : undefined;
      if (!real || invoked.some(x => x.name === real) || budget < 500) continue;
      let content = (await readSkillContent(real, allSkills[real])).trim();
      if (content.length > budget) content = content.slice(0, budget) + "\n…[skill truncated to fit the prompt]";
      budget -= content.length;
      invoked.push({ name: real, content });
    }
    const skills = await loadSkillsForManager({ skills: allSkills });
    const promptProjects = proj ? { [proj]: projects[proj]! } : projects;
    return chatPrompt(pend.map(fmt), recent, promptTasks, settings, promptProjects, skills, promptTeams, memory, skillFolderBlock(skillDir()) + invokedSkillsBlock(invoked, skillDir()) + (settings.managerFigma && getEngine(settings.manager.engine)?.figma === true ? figmaBlock(skillDir()) : ""));
  }, (st, msg) => { addMessage(st, { from: "manager", to: "all", text: chatReplyText(false, msg, tries), ...(proj ? { project: proj } : {}) }); });
  void executeManager("chat", prompt, run.id, cwd, dirs, run.manager, settings.managerCommands, async (ok, out) => {
    await write("manager", "manager", st => {
      const replied = messagesFor(st, proj).filter(m => m.from === "manager" && m.id > newest);
      if (replied.length) {
        for (const m of replied) st.messages.update(m.id, { kind: "chat" });
        return; // it answered through collab_send_message
      }
      const hasReply = ok && out.trim().length > 0;
      const text = chatReplyText(ok, out, tries);
      addMessage(st, { from: "manager", to: "all", text, ...(proj ? { project: proj } : {}), ...(hasReply ? { kind: "chat" } : {}) });
    });
    // /compact: the summary is written, so older chat can be dropped from the manager's context now
    if (pend.some(m => m.text.startsWith("[/compact]"))) await write("manager", "manager", st => {
      if (memorySettings(st.settings.get()).enabled) takeSummaryNotes(st);
      setChatFrom(st, proj, st.messages.nextId());
    }).catch(() => undefined);
    await afterManagerGit(proj ?? undefined);
  }, proj ?? undefined, handOff());
}
