/**
 * In-memory Store implementation over a plain State object (used by unit and smoke tests).
 */
import { matches, matchCount, queryStems } from "../textsearch.js";
import { removeTask, type FileLock, type Memory, type Message, type Run, type State, type Task } from "../store.js";
import { PANEL, type Dict, type HistoryWindow, type MemoryFilter, type MessageQuery, type RunFilter, type Store, type TaskFilter } from "./api.js";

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

function memoriesOf(s: State): Store["memories"] {
  const all = () => (s.memories ??= []);
  const fits = (m: Memory, f?: MemoryFilter) =>
    (f?.project === undefined || m.project === f.project) && (f?.status === undefined || m.status === f.status) &&
    (f?.kind === undefined || m.kind === f.kind) && (f?.pinned === undefined || !!m.pinned === f.pinned);
  return {
    get(id) { const m = all().find(x => x.id === id); return m && copy(m); },
    list(f) { return all().filter(m => fits(m, f)).map(copy); },
    insert(m) {
      const rec: Memory = { ...copy(m), id: (s.nextMemoryId ??= 1) };
      s.nextMemoryId++;
      all().push(rec);
      return copy(rec);
    },
    update(id, patch) {
      const m = all().find(x => x.id === id);
      if (!m) return undefined;
      applyPatch(m, patch, ID_ONLY);
      return copy(m);
    },
    delete(id) {
      const i = all().findIndex(x => x.id === id);
      if (i >= 0) all().splice(i, 1);
      return i >= 0;
    },
    search(query, f, limit = 20) {
      const stems = queryStems(query), text = (m: Memory) => `${m.topic ?? ""} ${m.text}`;
      return all().filter(m => fits(m, f) && matches(stems, text(m)))
        .sort((a, b) => matchCount(stems, text(b)) - matchCount(stems, text(a)) || b.id - a.id).slice(0, limit).map(copy);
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
      spend(since) {
        const by = new Map<string | null, { project: string | null; usd: number; tokens: number }>();
        for (const r of s.runs) {
          if (!r.usage || r.startedAt < since) continue;
          const project = r.project ?? null;
          const x = by.get(project) ?? { project, usd: 0, tokens: 0 };
          x.usd += r.usage.costUsd ?? 0; x.tokens += r.usage.tokens;
          by.set(project, x);
        }
        return [...by.values()].sort((a, b) => (a.project ?? "").localeCompare(b.project ?? ""));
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
          if (q?.kind !== undefined && m.kind !== q.kind) return false;
          return true;
        });
        out.sort((a, b) => a.id - b.id);
        if (q?.last !== undefined) out = q.last <= 0 ? [] : out.slice(-q.last);
        return out.map(copy);
      },
      nextId() { return s.nextMessageId; }
    },

    memories: memoriesOf(s),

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
