/** Discovery interview: one manager turn per run (JSON schema, no tools); a "ready" or unreadable answer chains one more run. */
import { promises as fs } from "node:fs";
import { COLLAB_DIR, type Settings } from "../store.js";
import { read, write } from "../db/tx.js";
import { interviewPrompt } from "../prompts.js";
import { INTERVIEW_SCHEMA, MAX_TURNS, readManagerJson, skillCatalog, validateTurn } from "../interview.js";
import { prepareAgySettings } from "../sandbox.js";
import { INTERVIEW_DRAFT_TIMEOUT_S, INTERVIEW_TIMEOUT_S, collabEnv, insertManagerRun, managerRoute } from "./common.js";
import { runManager } from "./manager-runner.js";
import { spawnEngine } from "./spawn.js";
import { takeManagerSlot, withManagerSlot } from "./state.js";
import { t } from "../i18n/index.js";

function runInterview(projectName: string, runId: number, manager: Settings["manager"], prompt: string, cwd: string, mustDraft: boolean, isRetry: boolean, release: () => void) {
  const schema = JSON.stringify(INTERVIEW_SCHEMA);
  void runManager("interview", runId, manager.engine, release, async () => {
    const route = managerRoute({ manager });
    const agySettings = route.engine === "agy"
      ? await prepareAgySettings({ sandbox: false, context7: false, interview: true })
      : undefined;
    return spawnEngine(route.engine, { model: route.model, prompt, cwd, permission: "edits", agySettings, interview: { schema }, env: collabEnv({ role: "manager", agent: "manager" }) });
  }, async (ok, out, stopped) => {
    type NextTurn = { runId: number; manager: Settings["manager"]; prompt: string; mustDraft: boolean; isRetry: boolean };
    const next = await write("manager", "manager", (st): NextTurn | null => {
      const p = st.projects.get(projectName);
      const iv = p?.interview;
      if (!p || !iv || iv.runId !== runId) return null; // cancelled, retried or restarted while running
      const now = new Date().toISOString();
      if (stopped) {
        iv.status = "error"; iv.error = t("interview.stopped"); delete iv.runId; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      if (!ok) {
        iv.status = "error"; iv.error = t("interview.runFailed", { out: out.trim().slice(-300) }); delete iv.runId; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      const skills = st.skills.all();
      const checked = validateTurn(readManagerJson(out), mustDraft, new Set(Object.keys(skills)));
      const chain = (nextMustDraft: boolean, nextIsRetry: boolean, reason: string | undefined, catalog: string): NextTurn | null => {
        if (p.archivedAt) { // archived between the end of this turn and here
          iv.status = "error"; iv.error = t("http.projectArchived", { name: projectName }); delete iv.runId; iv.updatedAt = now;
          st.projects.put(projectName, p);
          return null;
        }
        const settings = st.settings.get();
        const r = insertManagerRun(st, { kind: "interview", project: projectName, workdir: p.path, manager: settings.manager, startedAt: now });
        iv.status = "thinking"; iv.runId = r.id; delete iv.error; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return { runId: r.id, manager: settings.manager, prompt: interviewPrompt(p, iv, settings, nextMustDraft, reason, catalog), mustDraft: nextMustDraft, isRetry: nextIsRetry };
      };
      if (checked.ok) {
        if (checked.value.kind === "ready") {
          iv.finishRequested = true;
          return chain(true, false, undefined, skillCatalog(skills));
        }
        if (checked.value.kind === "questions") {
          iv.turns.push({ questions: checked.value.questions });
          iv.status = "asking";
        } else {
          iv.draft = checked.value.draft;
          iv.status = "draft";
        }
        delete iv.runId; delete iv.error; iv.updatedAt = now;
        st.projects.put(projectName, p);
        return null;
      }
      if (!isRetry) return chain(mustDraft, true, checked.reason, mustDraft ? skillCatalog(skills) : "");
      iv.status = "error"; iv.error = t("interview.unparsable", { reason: checked.reason }); delete iv.runId; iv.updatedAt = now;
      st.projects.put(projectName, p);
      return null;
    });
    if (next) runInterview(projectName, next.runId, next.manager, next.prompt, cwd, next.mustDraft, next.isRetry, takeManagerSlot(true)!); // chained: this run's handle still counts as active
  }, false, mustDraft ? INTERVIEW_DRAFT_TIMEOUT_S : INTERVIEW_TIMEOUT_S);
}

/** Runs one discovery-interview turn with the manager model (JSON schema, no tools). Caller updates `interview` first. */
export function startInterviewTurn(projectName: string): Promise<{ ok: boolean; error?: string }> {
  return withManagerSlot(() => ({ ok: false, error: t("interview.managerBusy") }), handOff => interviewTurnWithSlot(projectName, handOff));
}

async function interviewTurnWithSlot(projectName: string, handOff: () => () => void): Promise<{ ok: boolean; error?: string }> {
  const proj = await read(st => st.projects.get(projectName));
  if (!proj) return { ok: false, error: t("interview.projectNotFound") };
  const archived = () => ({ ok: false, error: t("http.projectArchived", { name: projectName }) });
  if (proj.archivedAt) return archived();
  if (!proj.interview) return { ok: false, error: t("interview.noInterview") };
  let cwd = COLLAB_DIR;
  try { if ((await fs.stat(proj.path)).isDirectory()) cwd = proj.path; } catch { /* missing */ }
  const started = await write("manager", "manager", st => {
    const p = st.projects.get(projectName);
    const iv = p?.interview;
    if (!p || !iv) return null;
    if (p.archivedAt) return "archived" as const;
    const settings = st.settings.get();
    const now = new Date().toISOString();
    const r = insertManagerRun(st, { kind: "interview", project: projectName, workdir: p.path, manager: settings.manager, startedAt: now });
    iv.status = "thinking"; iv.runId = r.id; delete iv.error; iv.updatedAt = now;
    st.projects.put(projectName, p);
    const mustDraft = iv.finishRequested === true || iv.turns.length >= MAX_TURNS;
    const catalog = mustDraft ? skillCatalog(st.skills.all()) : "";
    return { runId: r.id, manager: settings.manager, mustDraft, prompt: interviewPrompt(p, iv, settings, mustDraft, undefined, catalog) };
  });
  if (!started) return { ok: false, error: t("interview.projectNotFound") };
  if (started === "archived") return archived();
  runInterview(projectName, started.runId, started.manager, started.prompt, cwd, started.mustDraft, false, handOff());
  return { ok: true };
}
