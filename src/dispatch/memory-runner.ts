/**
 * Keeps the memory up to date (memory.ts): by fixed rules, or with the memory agent the user chose. An agent run has no tools and no
 * collab server, works beside the manager (it does not take the manager's slot), and only one runs at a time. When it fails twice on
 * the same records they are recorded by the rules instead.
 */
import { budgetStates, overBudget } from "../budget.js";
import type { Store } from "../db/api.js";
import { read, write } from "../db/tx.js";
import { getEngine } from "../engines/index.js";
import { readManagerJson } from "../interview.js";
import { applyMemoryOps, knownRecords, memoryDue, memoryPrompt, MEMORY_SCHEMA, parseMemoryOps, rawItems } from "../memory-agent.js";
import { memorySettings } from "../memory-config.js";
import { activeProjects, isArchived } from "../projects.js";
import { humanNames, markSeen, memoryScope, pendingRaw, recordByRules, saysSomething, takeSummaryNotes, type RawBatch } from "../memory.js";
import { prepareAgySettings } from "../sandbox.js";
import { COLLAB_DIR, type Settings } from "../store.js";
import { collabEnv, insertManagerRun } from "./common.js";
import { runManager } from "./manager-runner.js";
import { spawnEngine } from "./spawn.js";
import { handles, state } from "./state.js";
import { t } from "../i18n/index.js";

const CHECK_EVERY_MS = 5_000;
const TIMEOUT_S = 600;
const MAX_TRIES = 2;

let starting = false;
/** Scope → failed runs since the last one that worked. */
const failures = new Map<string, number>();
const failKey = (project: string | null) => project ?? "";

export const memoryAgentActive = () => starting || [...handles.values()].some(h => h.kind === "memory");

// an archived project's records wait until it is restored
const conversations = (st: Pick<Store, "projects">): (string | null)[] => [null, ...Object.keys(activeProjects(st.projects.all()))];
const newestAt = (b: RawBatch) => Math.max(0, Date.parse(b.messages.at(-1)?.at ?? "") || 0, Date.parse(b.tasks.at(-1)?.updatedAt ?? "") || 0);

/** Called on every dispatcher tick. `mayRun` = engines may start (not paused, a panel is open). */
export async function tendMemory(mayRun: boolean, now = Date.now()): Promise<void> {
  if (now - state.lastMemory < CHECK_EVERY_MS) return;
  state.lastMemory = now;
  const plan = await read(st => {
    const m = memorySettings(st.settings.get());
    if (!m.enabled) return null;
    const humans = humanNames(st), budgets = budgetStates(st);
    const waiting = conversations(st).map(project => ({ project, batch: pendingRaw(st, project) })).filter(w => w.batch.messages.length || w.batch.tasks.length);
    const byRules = waiting.filter(w => !m.agent || (failures.get(failKey(w.project)) ?? 0) >= MAX_TRIES).map(w => w.project);
    const due = m.agent ? waiting.filter(w => !byRules.includes(w.project) && !overBudget(budgets, w.project ?? undefined)).find(({ project, batch }) => {
      const userMessages = batch.messages.filter(x => humans.has(x.from) && saysSomething(x)).length;
      const last = st.runs.list({ kind: "memory" }).filter(r => (r.project ?? null) === project).at(-1);
      return memoryDue(m, { userMessages, pending: userMessages + batch.tasks.length, newest: newestAt(batch), lastRun: last ? Date.parse(last.startedAt) : 0 }, now);
    }) : undefined;
    return { byRules, due, summaries: Object.keys(st.notes.all()).some(k => k.startsWith("manager/hafiza")) };
  });
  if (!plan) return;
  if (plan.byRules.length || plan.summaries) await write("dispatcher", "system", st => {
    takeSummaryNotes(st);
    for (const project of plan.byRules) recordByRules(st, project);
  });
  for (const project of plan.byRules) failures.delete(failKey(project));
  if (plan.due && mayRun && !memoryAgentActive()) await startMemoryAgent(plan.due.project);
}

/** Runs the memory agent for one conversation now (also the panel's button). */
export async function startMemoryAgent(project: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (memoryAgentActive()) return { ok: false, error: t("dispatch.memory.busy") };
  starting = true;
  let handed = false;
  try {
    const run = await write("dispatcher", "system", st => {
      if (isArchived(st.projects.all(), project)) return { error: t("http.projectArchived", { name: project! }) };
      const settings = st.settings.get(), agent = memorySettings(settings).agent, scope = memoryScope(st, project);
      if (!agent) return { error: t("dispatch.memory.noAgent") };
      if (!getEngine(agent.engine)) return { error: t("dispatch.managerEngineUnavailable", { engine: agent.engine }) };
      if (scope === undefined) return { error: t("dispatch.plan.projectNotFound") };
      const { items, taken } = rawItems(pendingRaw(st, project), humanNames(st));
      if (!items.length) return { error: t("dispatch.memory.nothingNew") };
      const known = knownRecords(st, scope);
      return {
        id: insertManagerRun(st, { kind: "memory", project, workdir: COLLAB_DIR, manager: agent }).id,
        agent, scope, items, taken, known: known.map(m => m.id), prompt: memoryPrompt(project, items, known, settings.language)
      };
    });
    if ("error" in run) return { ok: false, error: run.error! };
    handed = true;
    void runManager("memory", run.id, run.agent.engine, () => { starting = false; }, () => spawnMemory(run.agent, run.prompt), async (ok, out, stopped) => {
      const ops = ok ? parseMemoryOps(readManagerJson(out)) : null;
      if (!ops) {
        if (!stopped) failures.set(failKey(project), (failures.get(failKey(project)) ?? 0) + 1);
        return;
      }
      failures.delete(failKey(project));
      await write("dispatcher", "system", st => {
        if (memoryScope(st, project) !== run.scope) return; // the project was removed meanwhile
        const n = applyMemoryOps(st, run.scope, ops, run.items, run.known);
        markSeen(st, run.scope, run.taken);
        st.runs.update(run.id, { output: t("dispatch.memory.done", n) });
      });
    }, false, TIMEOUT_S);
    return { ok: true };
  } finally {
    if (!handed) starting = false;
  }
}

async function spawnMemory(agent: Settings["manager"], prompt: string) {
  const agySettings = agent.engine === "agy" ? await prepareAgySettings({ sandbox: false, context7: false, interview: true }) : undefined;
  return spawnEngine(agent.engine, {
    model: agent.model, prompt, cwd: COLLAB_DIR, permission: "edits", agySettings, interview: { schema: JSON.stringify(MEMORY_SCHEMA) },
    env: collabEnv({ role: "manager", agent: "manager" })
  });
}
