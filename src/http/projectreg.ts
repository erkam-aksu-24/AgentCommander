/** Registers a project folder in state; shared by the new project dialog and the chat project card. */
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { longPath, type Project } from "../store.js";
import { readChatLines, restoreProjectChat } from "../chat.js";
import { folderId, projectId } from "../memory.js";
import { act } from "./runtime.js";
import { t } from "../i18n/index.js";

async function isGitRepo(dir: string): Promise<boolean> {
  try { await fs.stat(path.join(dir, ".git")); return true; } catch { return false; }
}

/** Adds (or updates) project `name` at the existing folder `dir`; restores its archived chat when state has none. */
export async function addProject(
  name: string, dir: string, extra: Pick<Project, "brief" | "conventions" | "interview"> = {}
): Promise<{ ok: true; git: boolean } | { ok: false; error: string }> {
  let st;
  try { st = await fs.stat(dir); } catch { return { ok: false, error: t("http.folderNotFound", { dir }) }; }
  if (!st.isDirectory()) return { ok: false, error: t("http.notAFolder") };
  const git = await isGitRepo(dir);
  const fullPath = longPath(path.resolve(dir));
  const lines = await readChatLines(fullPath);
  const defined = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== ""));
  await act(store => {
    const known = store.projects.get(name);
    const taken = new Set(Object.values(store.projects.all()).filter(p => p.name !== name).map(projectId));
    const id = known ? projectId(known) : taken.has(folderId(fullPath)) ? randomUUID().slice(0, 12) : folderId(fullPath);
    const proj: Project = { ...known, id, name, path: fullPath, git, ...defined };
    delete proj.archivedAt; // adding the name again brings an archived project back
    store.projects.put(name, proj);
    restoreProjectChat(store, proj, lines);
  });
  return { ok: true, git };
}
