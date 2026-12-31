/** The panel's view of the memory (src/memory.ts): look, search, add, pin, correct, retire, delete. */
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { act } from "../runtime.js";
import { read } from "../../db/tx.js";
import { memoryAgentActive, startMemoryAgent } from "../../dispatcher.js";
import { isRule, MEMORY_KINDS, memoryTextMax, PREFERENCES_COUNT_MAX, PREFERENCES_MAX, type MemoryView } from "../../memory-config.js";
import { addMemory, cut, memoryScope, moveRule, pendingRaw, projectId } from "../../memory.js";
import { generalFits, generalRules, parseTarget, projectRules, relink } from "../../memory-rules.js";
import type { MemoryKind } from "../../store.js";
import { t } from "../../i18n/index.js";

const LIST_MAX = 300;

const AddBody = z.object({ project: f.text(60), kind: f.text(20), text: f.text(3000), target: f.any(), overrides: f.any() });
const ChangeBody = z.object({ id: f.any(), text: f.any(), pinned: f.bool(), stale: f.bool(), target: f.any() });
const ScopeBody = z.object({ id: f.any(), project: f.text(60) });
const DeleteBody = z.object({ id: f.any() });
const RunBody = z.object({ project: f.text(60) });
const NoteBody = z.object({ key: f.text(120) });

const fullText = () => t("http.memory.full", { count: PREFERENCES_COUNT_MAX, chars: PREFERENCES_MAX });

export const memoryRoutes = new Hono<Env>();

memoryRoutes.get("/api/memory", async c => {
  const project = c.req.query("project") || null, q = (c.req.query("q") ?? "").slice(0, 200).trim();
  const status = c.req.query("status") === "stale" ? "stale" as const : "active" as const;
  const view = await read((st): MemoryView | null => {
    const scope = memoryScope(st, project);
    if (scope === undefined) return null;
    const all = st.memories.list({ project: scope });
    const active = all.filter(m => m.status === "active");
    const raw = pendingRaw(st, project);
    const replacedBy: MemoryView["replacedBy"] = {};
    for (const id of scope === null ? Object.values(st.projects.all()).map(projectId) : [scope])
      for (const m of projectRules(st, id)) if (m.overrides) (replacedBy[m.overrides] ??= []).push({ id: m.id, ...(m.target ? { target: m.target } : {}) });
    return {
      records: q ? st.memories.search(q, { project: scope, status }, 50) : (status === "stale" ? all.filter(m => m.status === "stale") : active).slice(-LIST_MAX).reverse(),
      counts: { active: active.length, stale: all.length - active.length, pinned: active.filter(m => m.pinned).length },
      waiting: raw.messages.length + raw.tasks.length,
      agentRunning: memoryAgentActive(),
      general: generalRules(st).reverse(),
      replacedBy
    };
  });
  return view ? json(c, 200, view) : json(c, 404, { error: "project not found" });
});

memoryRoutes.post("/api/memory", async c => {
  const b = await readJson(c, AddBody);
  if (!b.text) return bad(c, t("http.memory.empty"));
  if (!MEMORY_KINDS.includes(b.kind as MemoryKind)) return bad(c, t("http.memory.kind"));
  const target = parseTarget(b.target), overrides = b.overrides === undefined || b.overrides === null ? undefined : Number(b.overrides);
  const r = await act(st => {
    const scope = memoryScope(st, b.project || null);
    if (scope === undefined) return { missing: true };
    const rule = isRule({ kind: b.kind as MemoryKind, origin: "user", project: scope });
    if (target === null || (target && !rule)) return { error: t("http.memory.target") };
    if (overrides !== undefined && (b.kind !== "constraint" || !rule || !generalRules(st).some(m => m.id === overrides))) return { error: t("http.memory.overrides") };
    const rec = addMemory(st, {
      project: scope, kind: b.kind as MemoryKind, text: b.text, origin: "user", edited: true, target, overrides,
      sources: [{ type: "panel", id: 0, at: new Date().toISOString() }]
    });
    return rec ? { id: rec.id } : { error: fullText() };
  });
  if (r.missing) return json(c, 404, { error: "project not found" });
  return r.error ? bad(c, r.error) : json(c, 200, { ok: true, id: r.id });
});

memoryRoutes.post("/api/memory/change", async c => {
  const b = await readJson(c, ChangeBody);
  const text = typeof b.text === "string" ? b.text.trim() : undefined;
  if (text === "") return bad(c, t("http.memory.empty"));
  const target = parseTarget(b.target);
  const r = await act(st => {
    const m = st.memories.get(Number(b.id));
    if (!m) return { missing: true };
    if (target === null || (target && !isRule(m))) return { error: t("http.memory.target") };
    const now = new Date().toISOString();
    const next = text !== undefined && text !== m.text ? cut(text, memoryTextMax(m.kind)) : undefined;
    const active = b.stale === undefined ? m.status === "active" : !b.stale;
    if (m.kind === "preference" && active && (next || m.status !== "active") && !generalFits(st, next ?? m.text, m.status === "active" ? [m] : [])) return { error: fullText() };
    st.memories.update(m.id, {
      ...(next ? { // the user's own wording from now on
        text: next, edited: true, origin: "user" as const, updatedAt: now,
        sources: [...m.sources.slice(-11).map(({ type, id, at }) => ({ type, id, ...(at ? { at } : {}) })), { type: "panel" as const, id: 0, at: now }]
      } : {}),
      ...(b.target !== undefined ? { target } : {}),
      ...(b.pinned !== undefined ? { pinned: b.pinned || undefined } : {}),
      ...(b.stale !== undefined ? { status: b.stale ? "stale" as const : "active" as const, ...(b.stale ? {} : { mergedInto: undefined }) } : {})
    });
    return {};
  });
  if (r.missing) return json(c, 404, { error: "record not found" });
  return r.error ? bad(c, r.error) : json(c, 200, { ok: true });
});

/** Moves a rule between one project and all projects (`project` empty). */
memoryRoutes.post("/api/memory/scope", async c => {
  const b = await readJson(c, ScopeBody);
  const r = await act(st => {
    const m = st.memories.get(Number(b.id)), to = memoryScope(st, b.project || null);
    if (!m) return { missing: "record not found" };
    if (to === undefined) return { missing: "project not found" };
    const problem = moveRule(st, m, to);
    return problem ? { error: problem === "full" ? fullText() : t(`http.memory.move.${problem}`, { max: memoryTextMax("preference") }) } : {};
  });
  if (r.missing) return json(c, 404, { error: r.missing });
  return r.error ? bad(c, r.error) : json(c, 200, { ok: true });
});

memoryRoutes.post("/api/memory/delete", async c => {
  const { id } = await readJson(c, DeleteBody);
  const ok = await act(st => {
    relink(st, Number(id));
    return st.memories.delete(Number(id));
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "record not found" });
});

memoryRoutes.post("/api/memory/run", async c => {
  const { project } = await readJson(c, RunBody);
  const r = await startMemoryAgent(project || null);
  return r.ok ? json(c, 200, { ok: true }) : bad(c, r.error);
});

/** Shared notes (collab_write_note) are listed on the same screen; they come with /api/state. */
memoryRoutes.post("/api/memory/note/delete", async c => {
  const { key } = await readJson(c, NoteBody);
  const ok = await act(st => st.notes.delete(key));
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "note not found" });
});
