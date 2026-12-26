/** Planning: the manager reads a project's requirements, writes .agentcommander/ROADMAP.md and creates leveled tasks. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { COLLAB_DIR, type Project } from "../store.js";
import { APP_DIR, addMessage } from "../chat.js";
import { read, write } from "../db/tx.js";
import { isArchived } from "../projects.js";
import { planPrompt } from "../prompts.js";
import { loadSkillsForManager } from "../skills.js";
import { failUnstartedRun, humanNotes, insertManagerRun, managerMemory, prepErrorText } from "./common.js";
import { executeManager } from "./manager-runner.js";
import { withManagerSlot } from "./state.js";
import { t } from "../i18n/index.js";

export async function listRequirementFiles(project: Project, inbox: string): Promise<{ path: string; kind: string }[]> {
  const out: { path: string; kind: string }[] = [];
  const add = async (dir: string, kind: string, deep: boolean) => {
    let names: string[] = [];
    try { names = await fs.readdir(dir); } catch { return; }
    for (const n of names.sort()) {
      const full = path.join(dir, n);
      if (/\.(md|markdown|txt|pdf)$/i.test(n)) { try { if ((await fs.stat(full)).isFile()) out.push({ path: full, kind }); } catch { /* skip */ } }
      else if (deep && /^(docs?|requirements?|spec|specs|gereksinim\w*)$/i.test(n)) await add(full, kind, false);
    }
  };
  await add(inbox, "uploaded in the app", false);
  await add(project.path, "in the project folder", true);
  return out.slice(0, 60);
}

export const inboxDir = (project: string) => path.join(COLLAB_DIR, "projects", project.replace(/[^\w.-]/g, "_"), "inbox");

/** Manager plans a project: reads requirements, writes .agentcommander/ROADMAP.md, creates leveled tasks. */
export function startPlan(projectName: string): Promise<{ ok: boolean; error?: string }> {
  return withManagerSlot(() => ({ ok: false, error: t("dispatch.plan.managerBusy") }), handOff => planWithSlot(projectName, handOff));
}

async function planWithSlot(projectName: string, handOff: () => () => void): Promise<{ ok: boolean; error?: string }> {
  const archived = () => ({ ok: false, error: t("http.projectArchived", { name: projectName }) });
  const s0 = await read(st => {
    const settings = st.settings.get();
    if (isArchived(st.projects.all(), projectName)) return { paused: false as const, archived: true as const };
    if (settings.paused) return { paused: true as const };
    const project = st.projects.get(projectName);
    if (!project) return { paused: false as const, project: undefined };
    const skills = st.skills.all(), notes = humanNotes(st, project.name);
    return {
      paused: false as const,
      project,
      settings,
      before: st.tasks.list({ project: project.name }).length,
      skillCount: Object.keys(skills).length,
      notes,
      memory: managerMemory(st, project.name, project.brief ?? project.name, notes.join("\n")),
      teams: st.teams.all(),
      skills
    };
  });
  if ("archived" in s0) return archived();
  if (s0.paused) return { ok: false, error: t("dispatch.plan.paused") };
  const project = s0.project;
  if (!project) return { ok: false, error: t("dispatch.plan.projectNotFound") };
  const inbox = inboxDir(project.name);
  await fs.mkdir(path.join(project.path, APP_DIR), { recursive: true });
  const files = await listRequirementFiles(project, inbox);
  const run = await write("manager", "manager", st => {
    const p = st.projects.get(projectName);
    if (!p) return null;
    if (p.archivedAt) return "archived" as const;
    p.planStatus = "planning"; delete p.planNote;
    st.projects.put(projectName, p);
    return insertManagerRun(st, { kind: "plan", project: projectName, workdir: project.path });
  });
  if (!run) return { ok: false, error: t("dispatch.plan.projectNotFound") };
  if (run === "archived") return archived();
  let prompt: string;
  try {
    const planSkills = await loadSkillsForManager(s0);
    const planTeams = Object.fromEntries(Object.entries(s0.teams).filter(([, t]) => !t.project || t.project === project.name));
    prompt = planPrompt(project, files, s0.settings, s0.skillCount, s0.notes, planSkills, planTeams, s0.memory);
  } catch (e) {
    await failUnstartedRun(run.id, e, (st, msg) => {
      const p = st.projects.get(projectName);
      if (p?.planStatus === "planning") { p.planStatus = "error"; p.planNote = msg; st.projects.put(projectName, p); }
    });
    return { ok: false, error: prepErrorText(e) };
  }
  void executeManager("plan", prompt, run.id, project.path, [COLLAB_DIR], run.manager, s0.settings.managerCommands, async (ok, out) => {
    const roadmapPath = path.join(project.path, APP_DIR, "ROADMAP.md");
    let roadmap = false;
    try { await fs.access(roadmapPath); roadmap = true; } catch { /* missing */ }
    await write("manager", "manager", st => {
      const p = st.projects.get(projectName);
      const created = st.tasks.list({ project: projectName }).length - s0.before;
      if (p) {
        p.planStatus = ok && roadmap ? "ready" : "error"; p.plannedAt = new Date().toISOString();
        p.planNote = ok && roadmap ? t("dispatch.plan.created", { count: created }) : (roadmap ? out.slice(-400) : t("dispatch.plan.noRoadmap", { out: out.slice(-300) }));
        st.projects.put(projectName, p);
      }
      addMessage(st, {
        from: "manager", to: "all", project: projectName,
        text: ok && roadmap ? t("dispatch.plan.ready", { name: projectName, count: created, path: roadmapPath }) : t("dispatch.plan.failed", { name: projectName, note: (p?.planNote ?? "").slice(0, 300) })
      });
    });
  }, project.name, handOff());
  return { ok: true };
}
