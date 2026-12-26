/** The panel's view of the memory (src/memory.ts): look, search, add, pin, correct, retire, delete. */
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { act } from "../runtime.js";
import { read } from "../../db/tx.js";
import { memoryAgentActive, startMemoryAgent } from "../../dispatcher.js";
import { MEMORY_KINDS, memoryTextMax, type MemoryView } from "../../memory-config.js";
import { addMemory, cut, memoryScope, pendingRaw } from "../../memory.js";
import type { MemoryKind } from "../../store.js";
import { t } from "../../i18n/index.js";

const LIST_MAX = 300;

const AddBody = z.object({ project: f.text(60), kind: f.text(20), text: f.text(3000) });
const ChangeBody = z.object({ id: f.any(), text: f.any(), pinned: f.bool(), stale: f.bool() });
const DeleteBody = z.object({ id: f.any() });
const RunBody = z.object({ project: f.text(60) });
const NoteBody = z.object({ key: f.text(120) });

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
    return {
      records: q ? st.memories.search(q, { project: scope, status }, 50) : (status === "stale" ? all.filter(m => m.status === "stale") : active).slice(-LIST_MAX).reverse(),
      counts: { active: active.length, stale: all.length - active.length, pinned: active.filter(m => m.pinned).length },
      waiting: raw.messages.length + raw.tasks.length,
      agentRunning: memoryAgentActive()
    };
  });
  return view ? json(c, 200, view) : json(c, 404, { error: "project not found" });
});

memoryRoutes.post("/api/memory", async c => {
  const b = await readJson(c, AddBody);
  if (!b.text) return bad(c, t("http.memory.empty"));
  if (!MEMORY_KINDS.includes(b.kind as MemoryKind)) return bad(c, t("http.memory.kind"));
  const rec = await act(st => {
    const scope = memoryScope(st, b.project || null);
    return scope === undefined ? null : addMemory(st, { project: scope, kind: b.kind as MemoryKind, text: b.text, origin: "user", edited: true, sources: [{ type: "panel", id: 0, at: new Date().toISOString() }] });
  });
  return rec ? json(c, 200, { ok: true, id: rec.id }) : json(c, 404, { error: "project not found" });
});

memoryRoutes.post("/api/memory/change", async c => {
  const b = await readJson(c, ChangeBody);
  const text = typeof b.text === "string" ? b.text.trim() : undefined;
  if (text === "") return bad(c, t("http.memory.empty"));
  const ok = await act(st => {
    const m = st.memories.get(Number(b.id));
    if (!m) return false;
    const now = new Date().toISOString();
    st.memories.update(m.id, {
      ...(text !== undefined && text !== m.text ? { // the user's own wording from now on
        text: cut(text, memoryTextMax(m.kind)), edited: true, origin: "user" as const, updatedAt: now,
        sources: [...m.sources.slice(-11).map(({ type, id, at }) => ({ type, id, ...(at ? { at } : {}) })), { type: "panel" as const, id: 0, at: now }]
      } : {}),
      ...(b.pinned !== undefined ? { pinned: b.pinned || undefined } : {}),
      ...(b.stale !== undefined ? { status: b.stale ? "stale" as const : "active" as const, ...(b.stale ? {} : { mergedInto: undefined }) } : {})
    });
    return true;
  });
  return ok ? json(c, 200, { ok: true }) : json(c, 404, { error: "record not found" });
});

memoryRoutes.post("/api/memory/delete", async c => {
  const { id } = await readJson(c, DeleteBody);
  const ok = await act(st => st.memories.delete(Number(id)));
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
