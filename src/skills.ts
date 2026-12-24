/**
 * Skill library. Metadata (name, description, source, size, global flag) lives in state.json; the SKILL.md body lives in
 * <COLLAB_DIR>/skills/<name>.md so hundreds of skills don't bloat the state file or the dashboard's 1.5s polling.
 * A worker's prompt gets only: skills attached to its task (task.skills) + skills flagged `global`, within a size budget.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { read, write } from "./db/tx.js";
import { COLLAB_DIR, type Skill, type State, type Task } from "./store.js";

const DIR = path.join(COLLAB_DIR, "skills");
export const SKILL_NAME_RE = /^[\w. -]{1,60}$/;
export const SKILL_PROMPT_BUDGET = 12_000; // characters of inline skill text in one worker prompt (the prompt limit is ~28K); the rest is a read-on-demand index
export const MAX_SKILLS_PER_TASK = 12;
export const skillDir = () => DIR;

const safe = (n: string) => n.replace(/[^\w.-]/g, "_");
export const skillFile = (name: string) => path.join(DIR, `${safe(name)}.md`);

export async function readSkillContent(name: string, meta?: Skill): Promise<string> {
  try { return await fs.readFile(skillFile(name), "utf8"); } catch { return meta?.content ?? ""; }
}

export async function saveSkill(
  actor: string, s: { name: string; content: string; description?: string; source?: string; global: boolean }
): Promise<void> {
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(skillFile(s.name), s.content, "utf8");
  await write(actor, undefined, st => {
    const prev = st.skills.get(s.name);
    st.skills.put(s.name, {
      name: s.name, global: s.global, updatedAt: new Date().toISOString(), size: Buffer.byteLength(s.content, "utf8"),
      ...((s.description ?? prev?.description) ? { description: s.description ?? prev?.description } : {}),
      ...((s.source ?? prev?.source) ? { source: s.source ?? prev?.source } : {}),
      ...(prev?.levels?.length ? { levels: prev.levels } : {}), ...(prev?.manager ? { manager: true } : {})
    });
  });
}

export async function deleteSkill(actor: string, name: string): Promise<void> {
  await fs.rm(skillFile(name), { force: true });
  await write(actor, undefined, st => {
    st.skills.delete(name);
    for (const [key, p] of Object.entries(st.profiles.all())) {
      const skills = p.skills.filter(x => x !== name);
      if (skills.length !== p.skills.length) {
        p.skills = skills;
        st.profiles.put(key, p);
      }
    }
    for (const t of st.tasks.list()) {
      if (t.skills?.includes(name)) st.tasks.update(t.id, { skills: t.skills.filter(x => x !== name) });
    }
    for (const [key, tm] of Object.entries(st.teams.all())) {
      const skills = tm.skills.filter(x => x !== name);
      if (skills.length !== tm.skills.length) {
        tm.skills = skills;
        st.teams.put(key, tm);
      }
    }
    const settings = st.settings.get();
    const using = Object.values(settings.profiles ?? {}).filter(p => p.skills.includes(name));
    for (const p of using) p.skills = p.skills.filter(x => x !== name);
    if (using.length) st.settings.set(settings);
  });
}

/** Older versions stored the body inside state.json; move it to a file. Idempotent and cheap when there is nothing to do. */
export async function migrateLegacySkills(actor: string): Promise<number> {
  const legacy = await read(st => Object.values(st.skills.all()).filter(k => typeof k.content === "string"));
  if (!legacy.length) return 0;
  await fs.mkdir(DIR, { recursive: true });
  for (const k of legacy) await fs.writeFile(skillFile(k.name), k.content as string, "utf8");
  await write(actor, undefined, st => {
    for (const [key, k] of Object.entries(st.skills.all())) {
      if (typeof k.content !== "string") continue;
      k.size = Buffer.byteLength(k.content, "utf8");
      delete k.content;
      st.skills.put(key, k);
    }
  });
  return legacy.length;
}

async function collect(s: Pick<State, "skills">, names: string[], budget: number): Promise<{ name: string; content: string }[]> {
  const out: { name: string; content: string }[] = [];
  let left = budget;
  for (const name of [...new Set(names)].filter(n => s.skills[n])) {
    if (left < 500) break;
    let content = (await readSkillContent(name, s.skills[name])).trim();
    if (!content) continue;
    if (content.length > left) content = content.slice(0, left) + "\n…[skill truncated to fit the prompt]";
    left -= content.length;
    out.push({ name, content });
  }
  return out;
}

export interface SkillIndexEntry { name: string; file: string; description: string }

/**
 * Skills for one worker prompt. Inline (full text, within the budget): the task's own skills, skills assigned to its level, then global ones.
 * Everything else the worker is entitled to — the team's skills (any number) and task skills that did not fit — goes into an index
 * (name + one line); the worker reads the relevant files itself from the skills folder.
 */
export async function loadWorkerSkills(s: Pick<State, "skills" | "teams">, t: Task, level = t.level ?? 3, budget = SKILL_PROMPT_BUDGET, profileSkills: string[] = []): Promise<{ inline: { name: string; content: string }[]; index: SkillIndexEntry[] }> {
  const byLevel = Object.values(s.skills).filter(k => k.levels?.includes(level)).map(k => k.name);
  const globals = Object.values(s.skills).filter(k => k.global).map(k => k.name);
  const inline = await collect(s, [...(t.skills ?? []), ...profileSkills, ...byLevel, ...globals], budget);
  const got = new Set(inline.map(k => k.name));
  const team = t.team ? s.teams[t.team] : undefined;
  const index = [...new Set([...(t.skills ?? []), ...profileSkills, ...(team?.skills ?? [])])]
    .filter(n => s.skills[n] && !got.has(n))
    .map(n => ({ name: n, file: `${safe(n)}.md`, description: (s.skills[n]!.description ?? "").replace(/\s+/g, " ").replace(/^Use when building UI, pages or components in the visual style of\s*/i, "UI style of ").slice(0, 90) }));
  return { inline, index };
}

/** Skill texts for a manager run (plan / review): skills assigned to the manager, then global ones. */
export async function loadSkillsForManager(s: Pick<State, "skills">, budget = 8_000): Promise<{ name: string; content: string }[]> {
  const mine = Object.values(s.skills).filter(k => k.manager).map(k => k.name);
  const globals = Object.values(s.skills).filter(k => k.global).map(k => k.name);
  return collect(s, [...mine, ...globals], budget);
}

/** Total size (KB) of the skills a level's workers always get (level-assigned + global), to warn about the prompt budget. */
export function levelSkillBytes(s: Pick<State, "skills">, level: number): number {
  return Object.values(s.skills).filter(k => k.global || k.levels?.includes(level)).reduce((n, k) => n + (k.size ?? 0), 0);
}
