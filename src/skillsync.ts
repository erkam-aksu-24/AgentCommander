/**
 * Imports the skills Claude Code itself knows (the ones its "/" menu lists) into the dashboard's skill library, so they show up in the
 * message box's "/" list and can be attached to tasks. Sources: ~/.claude/skills, plugins from installed_plugins.json, and the plugin folders the
 * desktop app syncs (plugins/synced/<id>/<plugin>). Skills already in the library are left alone. Only .md files are read; scripts are never copied.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { read } from "./db/tx.js";
import { COLLAB_DIR } from "./store.js";
import { saveSkill, SKILL_NAME_RE } from "./skills.js";

export interface Found { name: string; description: string; source: string; content: string; refs: { name: string; content: string }[]; /** the older <plugin>-<skill> spelling, so an earlier import is not duplicated */ alt?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
const MAX_REFS = 25;
const MAX_FILE = 120_000;

const exists = async (p: string) => { try { await fs.stat(p); return true; } catch { return false; } };
const dirs = async (p: string) => { try { return (await fs.readdir(p, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };

function validName(n: string): string {
  const s = n.replace(/[^\w. -]/g, "-").replace(/-+/g, "-").slice(0, 60).replace(/^-|-$/g, "");
  return SKILL_NAME_RE.test(s) ? s : "";
}

/** description: from the SKILL.md frontmatter (single line, or a folded/literal block). */
function descriptionOf(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  if (lines[0]?.trim() !== "---") return "";
  const end = lines.indexOf("---", 1);
  const fm = lines.slice(1, end < 0 ? undefined : end);
  const i = fm.findIndex(l => /^description:/i.test(l));
  if (i < 0) return "";
  const first = fm[i]!.replace(/^description:\s*/i, "").trim();
  if (first && !/^[>|][+-]?$/.test(first)) return first.replace(/^["']|["']$/g, "").slice(0, 600);
  const parts: string[] = [];
  for (const l of fm.slice(i + 1)) { if (/^\s+\S/.test(l)) parts.push(l.trim()); else break; }
  return parts.join(" ").slice(0, 600);
}

async function readSkillDir(dir: string, name: string, source: string): Promise<Found | null> {
  let content: string;
  try { content = (await fs.readFile(path.join(dir, "SKILL.md"), "utf8")).replace(/^\uFEFF/, ""); } catch { return null; }
  if (!content.trim()) return null;
  const refs: { name: string; content: string }[] = [];
  try {
    for (const f of (await fs.readdir(path.join(dir, "references"))).filter(x => x.toLowerCase().endsWith(".md")).sort().slice(0, MAX_REFS)) {
      const stem = f.replace(/\.md$/i, "");
      const rn = validName(`${name}-${stem}`);
      if (!rn) continue;
      const st = await fs.stat(path.join(dir, "references", f));
      if (st.size > MAX_FILE) continue;
      refs.push({ name: rn, content: (await fs.readFile(path.join(dir, "references", f), "utf8")).replace(/^\uFEFF/, "") });
    }
  } catch { /* no references folder */ }
  // links inside the skill point at references/x.md; the library uses flat names
  const relink = (t: string) => t.replace(/(\]\(|`)(?:references\/)?([A-Za-z0-9_-]+)\.md(\)|`)/g, (m, open, stem, close) =>
    refs.some(r => r.name === validName(`${name}-${stem}`)) ? `${open}${validName(`${name}-${stem}`)}.md${close}` : m);
  return { name, description: descriptionOf(content), source, content: relink(content).slice(0, MAX_FILE), refs: refs.map(r => ({ name: r.name, content: relink(r.content) })) };
}

async function pluginName(root: string, fallback: string): Promise<string> {
  try {
    const j = JSON.parse(await fs.readFile(path.join(root, ".claude-plugin", "plugin.json"), "utf8")) as { name?: string };
    if (j.name) return j.name;
  } catch { /* no manifest */ }
  return UUID.test(fallback) ? "" : fallback;
}

const skillName = (plugin: string, folder: string) => validName(folder.toLowerCase().startsWith(plugin.toLowerCase() + "-") ? folder : `${plugin}-${folder}`);

/** Everything Claude Code offers, de-duplicated by library name. */
export async function discoverClaudeSkills(home = os.homedir()): Promise<Found[]> {
  const out = new Map<string, Found>();
  const add = (f: Found | null) => { if (f && f.name && !out.has(f.name)) out.set(f.name, f); };
  const claude = path.join(home, ".claude");

  for (const d of await dirs(path.join(claude, "skills"))) {
    const n = validName(d);
    if (n) add(await readSkillDir(path.join(claude, "skills", d), n, "claude-code"));
  }

  const plugins: { root: string; plugin: string }[] = [];
  try {
    const j = JSON.parse(await fs.readFile(path.join(claude, "plugins", "installed_plugins.json"), "utf8")) as { plugins?: Record<string, unknown> } & Record<string, unknown>;
    for (const [key, v] of Object.entries(j.plugins ?? j)) {
      const e = (Array.isArray(v) ? v[0] : v) as { installPath?: string } | undefined;
      if (e?.installPath && (await exists(e.installPath))) plugins.push({ root: e.installPath, plugin: key.split("@")[0]! });
    }
  } catch { /* none installed */ }
  const synced = path.join(claude, "plugins", "synced");
  for (const id of await dirs(synced)) for (const d of await dirs(path.join(synced, id))) {
    const root = path.join(synced, id, d);
    const plugin = await pluginName(root, d);
    if (plugin && (await exists(path.join(root, "skills")))) plugins.push({ root, plugin });
  }
  for (const { root, plugin } of plugins) for (const d of await dirs(path.join(root, "skills"))) {
    const n = skillName(plugin, d);
    if (!n) continue;
    const f = await readSkillDir(path.join(root, "skills", d), n, plugin);
    const alt = validName(`${plugin}-${d}`);
    if (f && alt && alt !== n) f.alt = alt;
    add(f);
  }
  return [...out.values()];
}

/** Names the importer has already looked at. A skill the user deletes from the library stays deleted: its name is here, so auto-sync never brings it back. */
const SEEN_FILE = path.join(COLLAB_DIR, "skillsync-seen.json");

async function readSeen(): Promise<Set<string> | null> {
  try {
    const j: unknown = JSON.parse(await fs.readFile(SEEN_FILE, "utf8"));
    return Array.isArray(j) ? new Set(j.filter((x): x is string => typeof x === "string")) : null;
  } catch { return null; }
}

async function writeSeen(seen: Set<string>): Promise<void> {
  await fs.mkdir(COLLAB_DIR, { recursive: true });
  await fs.writeFile(SEEN_FILE, JSON.stringify([...seen].sort()), "utf8");
}

/** Saves one skill and its references (the references the library does not have yet). Returns how many references were saved. */
async function importSkill(actor: string, f: Found, have: Record<string, unknown>): Promise<number> {
  await saveSkill(actor, { name: f.name, content: f.content, description: f.description, source: f.source, global: false });
  let refs = 0;
  for (const r of f.refs) if (!have[r.name]) { await saveSkill(actor, { name: r.name, content: r.content, description: `${f.name} reference: ${r.name.slice(f.name.length + 1)}`, source: f.source, global: false }); refs++; }
  return refs;
}

/** Adds the skills (and their references) that the library does not have yet. Manual: the "/senkronla" command and the sync button. */
export async function syncClaudeSkills(actor: string, opts: { dry?: boolean } = {}): Promise<{ added: string[]; present: number; refs: number }> {
  const have = await read(st => st.skills.all());
  const found = await discoverClaudeSkills();
  const added: string[] = [];
  let present = 0, refs = 0;
  for (const f of found) {
    if (have[f.name] || (f.alt && have[f.alt])) { present++; continue; }
    added.push(f.name);
    if (opts.dry) continue;
    refs += await importSkill(actor, f, have);
  }
  if (!opts.dry) await writeSeen(new Set([...((await readSeen()) ?? []), ...found.map(f => f.name)]));
  return { added, present, refs };
}

let autoRunning = false;

/**
 * Runs in the background (every few seconds): picks up skills that appeared in Claude Code since the last run, so they show in the
 * message box's "/" list without a manual sync. The first run treats the current library as already seen, so nothing is re-imported in bulk.
 */
export async function autoSyncClaudeSkills(actor: string): Promise<string[]> {
  if (autoRunning) return [];
  autoRunning = true;
  try {
    const have = await read(st => st.skills.all());
    const saved = await readSeen();
    const seen = new Set(saved ?? Object.keys(have));
    const before = seen.size;
    const added: string[] = [];
    for (const f of await discoverClaudeSkills()) {
      const names = [f.name, ...(f.alt ? [f.alt] : [])];
      const inLibrary = names.some(n => have[n]);
      const wasSeen = names.some(n => seen.has(n));
      seen.add(f.name);
      if (inLibrary || wasSeen) continue;
      await importSkill(actor, f, have);
      added.push(f.name);
    }
    if (saved === null || seen.size !== before) await writeSeen(seen);
    return added;
  } catch { return []; }
  finally { autoRunning = false; }
}
