/**
 * JSON backend for the Store interface on top of legacy state.json and its folder lock.
 */
import { removeTask, type FileLock, type Message, type Run, type State, type Task } from "../../store.js";
import { PANEL, type Backend, type Dict, type HistoryWindow, type MessageQuery, type RunFilter, type Store, type TaskFilter } from "../api.js";
import { collectAppends, flushAppends } from "../appendQueue.js";
import { inTransaction, runInTransaction } from "../guard.js";
import { MAX_MESSAGES_KEPT, MAX_RUNS_KEPT, readLegacy, saveLegacy, withLegacyLock } from "../legacy.js";

const TASK_FROZEN = new Set(["id", "log"]);
const ID_ONLY = new Set(["id"]);

function stripUndefined<T>(v: T): T {
  if (Array.isArray(v)) { for (const x of v) stripUndefined(x); return v; }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      if (o[k] === undefined) delete o[k];
      else stripUndefined(o[k]);
    }
  }
  return v;
}

const copy = <T>(v: T): T => stripUndefined(structuredClone(v));

function applyPatch(target: object, patch: Record<string, unknown>, ignore: ReadonlySet<string>): void {
  const dst = target as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (ignore.has(k)) continue;
    if (v === undefined) delete dst[k];
    else dst[k] = copy(v);
  }
}

function dict<T>(rec: Record<string, T>): Dict<T> {
  return {
    get(key) { return Object.hasOwn(rec, key) ? copy(rec[key]!) : undefined; },
    all() { return copy(rec); },
    put(key, v) { rec[key] = copy(v); },
    delete(key) {
      if (!Object.hasOwn(rec, key)) return false;
      delete rec[key];
      return true;
    }
  };
}

/** Exposes a legacy `State` object through the `Store` repository interface. */
export function storeOf(s: State): Store {
  const locks: Dict<FileLock> = {
    get(key) {
      if (!Object.hasOwn(s.locks, key)) return undefined;
      const l = s.locks[key]!;
      return l.expiresAt <= Date.now() ? undefined : copy(l);
    },
    all() {
      const now = Date.now();
      const out: Record<string, FileLock> = {};
      for (const [k, l] of Object.entries(s.locks)) if (l.expiresAt > now) out[k] = copy(l);
      return out;
    },
    put(key, v) { s.locks[key] = copy(v); },
    delete(key) {
      if (!Object.hasOwn(s.locks, key)) return false;
      const alive = s.locks[key]!.expiresAt > Date.now();
      delete s.locks[key];
      return alive;
    }
  };

  return {
    tasks: {
      get(id) {
        const t = s.tasks.find(x => x.id === id);
        return t ? copy(t) : undefined;
      },
      list(f?: TaskFilter) {
        const out = s.tasks.filter(t =>
          (f?.status === undefined || t.status === f.status) &&
          (f?.project === undefined || t.project === f.project) &&
          (f?.assignee === undefined || t.assignee === f.assignee) &&
          (f?.team === undefined || t.team === f.team)
        );
        out.sort((a, b) => a.id - b.id);
        return out.map(copy);
      },
      insert(t) {
        const item = copy({ id: 0, ...t }) as Task;
        item.id = s.nextTaskId++;
        s.tasks.push(item);
        return copy(item);
      },
      update(id, patch) {
        const t = s.tasks.find(x => x.id === id);
        if (!t) return undefined;
        applyPatch(t, patch as Record<string, unknown>, TASK_FROZEN);
        return copy(t);
      },
      addLog(id, e) {
        const t = s.tasks.find(x => x.id === id);
        if (t) t.log.push(copy(e));
      },
      delete(id) { return removeTask(s, id); }
    },

    runs: {
      get(id) {
        const r = s.runs.find(x => x.id === id);
        return r ? copy(r) : undefined;
      },
      list(f?: RunFilter) {
        const out = s.runs.filter(r =>
          (f?.kind === undefined || r.kind === f.kind) &&
          (f?.taskId === undefined || r.taskId === f.taskId) &&
          (f?.project === undefined || r.project === f.project) &&
          (f?.status === undefined || r.status === f.status)
        );
        out.sort((a, b) => a.id - b.id);
        return out.map(copy);
      },
      insert(r) {
        const item = copy({ id: 0, ...r }) as Run;
        item.id = s.nextRunId++;
        s.runs.push(item);
        return copy(item);
      },
      update(id, patch) {
        const r = s.runs.find(x => x.id === id);
        if (!r) return undefined;
        applyPatch(r, patch as Record<string, unknown>, ID_ONLY);
        return copy(r);
      },
      attempts(taskId, sinceRunId) {
        let n = 0;
        for (const r of s.runs) if (r.kind === "worker" && r.taskId === taskId && !r.stopped && r.id >= sinceRunId) n++;
        return n;
      },
      lastWorkerOutput(taskId) {
        let best: Run | undefined;
        for (const r of s.runs) if (r.kind === "worker" && r.taskId === taskId && r.output.length > 0 && (!best || r.id > best.id)) best = r;
        return best ? copy(best) : undefined;
      },
      nextId() { return s.nextRunId; }
    },

    messages: {
      insert(m) {
        const item = copy({ id: 0, ...m }) as Message;
        item.id = s.nextMessageId++;
        s.messages.push(item);
        return copy(item);
      },
      update(id, patch) {
        const m = s.messages.find(x => x.id === id);
        if (!m) return undefined;
        applyPatch(m, patch as Record<string, unknown>, ID_ONLY);
        return copy(m);
      },
      query(q?: MessageQuery) {
        let out = s.messages.filter(m => {
          if (q?.conversation !== undefined) {
            if (q.conversation === null ? m.project !== undefined : m.project !== q.conversation) return false;
          }
          if (q?.visibleTo !== undefined && m.project !== undefined && m.project !== q.visibleTo) return false;
          if (q?.afterId !== undefined && !(m.id > q.afterId)) return false;
          if (q?.minId !== undefined && !(m.id >= q.minId)) return false;
          if (q?.toAny !== undefined && !q.toAny.includes(m.to)) return false;
          if (q?.from !== undefined && m.from !== q.from) return false;
          if (q?.notFrom !== undefined && m.from === q.notFrom) return false;
          if (q?.involving !== undefined && m.to !== "all" && m.to !== q.involving && m.from !== q.involving) return false;
          return true;
        });
        out.sort((a, b) => a.id - b.id);
        if (q?.last !== undefined) out = q.last <= 0 ? [] : out.slice(-q.last);
        return out.map(copy);
      },
      nextId() { return s.nextMessageId; }
    },

    projects: dict(s.projects),
    teams: dict(s.teams),
    skills: dict(s.skills),
    profiles: dict(s.profiles),
    notes: dict(s.notes),
    locks,
    agents: dict(s.agents),

    cursors: {
      get(agent) { return Object.hasOwn(s.cursors, agent) ? s.cursors[agent]! : 0; },
      set(agent, v) { s.cursors[agent] = v; }
    },

    settings: {
      get() { return copy(s.settings); },
      set(next) { s.settings = copy(next); }
    },

    snapshot(win: HistoryWindow = PANEL): State {
      const allMsgs = [...s.messages].sort((a, b) => a.id - b.id);
      const messages = win.messages <= 0 ? [] : allMsgs.length <= win.messages ? allMsgs : allMsgs.slice(-win.messages);
      const allRuns = [...s.runs].sort((a, b) => a.id - b.id);
      const tail = win.runs <= 0 ? 0 : Math.min(allRuns.length, win.runs);
      const cutoff = allRuns.length - tail;
      const runs = allRuns.filter((r, i) => i >= cutoff || r.status === "running");
      const tasks = [...s.tasks].sort((a, b) => a.id - b.id);
      const now = Date.now();
      const liveLocks: Record<string, FileLock> = {};
      for (const [k, l] of Object.entries(s.locks)) if (l.expiresAt > now) liveLocks[k] = copy(l);
      return {
        nextMessageId: s.nextMessageId,
        nextTaskId: s.nextTaskId,
        messages: messages.map(copy),
        tasks: tasks.map(copy),
        notes: copy(s.notes),
        locks: liveLocks,
        agents: copy(s.agents),
        cursors: copy(s.cursors),
        profiles: copy(s.profiles),
        skills: copy(s.skills),
        projects: copy(s.projects),
        teams: copy(s.teams),
        runs: runs.map(copy),
        nextRunId: s.nextRunId,
        settings: copy(s.settings)
      };
    }
  };
}

/** Opens the JSON file backend stored in `dir` (`state.json` + `state.lock`). */
export function openJson(dir: string): Backend {
  return {
    keep: { messages: MAX_MESSAGES_KEPT, runs: MAX_RUNS_KEPT },
    async read<T>(fn: (st: Store) => T): Promise<T> {
      if (inTransaction()) throw new Error("nested state transaction");
      const state = await readLegacy(dir);
      return runInTransaction(() => fn(storeOf(state)));
    },
    async write<T>(actor: string, role: string | undefined, fn: (st: Store) => T): Promise<T> {
      if (inTransaction()) throw new Error("nested state transaction");
      return withLegacyLock(dir, async () => {
        const state = await readLegacy(dir);
        const now = Date.now();
        for (const [p, l] of Object.entries(state.locks)) if (l.expiresAt <= now) delete state.locks[p];
        state.agents[actor] = { lastSeen: new Date().toISOString(), ...(role ? { role } : {}) };
        const { result, items } = runInTransaction(() => collectAppends(() => fn(storeOf(state))));
        await saveLegacy(dir, state);
        await flushAppends(items);
        return result;
      });
    },
    close() { /* nothing to close for the JSON backend */ }
  };
}
