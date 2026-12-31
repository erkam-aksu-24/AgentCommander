/**
 * Contract tests for the state store (src/db/api.ts). The same cases run against every backend; each case gets a fresh
 * backend on its own temp folder. Do not weaken a case to make a backend pass: the rules come from src/db/api.ts.
 */
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Backend, Store } from "../src/db/api.js";
import { PANEL } from "../src/db/api.js";
import { defaultSettings, type Memory, type Message, type Run, type Settings, type Task } from "../src/store.js";
import { locale as serverLocale, setLocale } from "../src/i18n/index.js";

const T0 = "2026-11-28T10:00:00.000Z";
export const newTask = (title: string, extra: Partial<Task> = {}): Omit<Task, "id"> =>
  ({ title, description: "", status: "todo", assignee: null, createdBy: "t", createdAt: T0, updatedAt: T0, log: [], ...extra });
export const newRun = (taskId: number, extra: Partial<Run> = {}): Omit<Run, "id"> =>
  ({ taskId, agent: "w", model: "agy:m", kind: "worker", startedAt: T0, status: "ok", workdir: "", output: "", ...extra });
export const newMsg = (extra: Partial<Message> = {}): Omit<Message, "id"> => ({ from: "a", to: "all", text: "x", at: T0, ...extra });

type Case = (b: Backend) => Promise<void>;
const cases: [string, Case][] = [];
const it = (name: string, fn: Case) => { cases.push([name, fn]); };
const w = <T>(b: Backend, fn: (st: Store) => T) => b.write("t", "human", fn);

it("fresh store is empty with default settings", async b => {
  await b.read(st => {
    assert.deepEqual(st.tasks.list(), []);
    assert.deepEqual(st.runs.list(), []);
    assert.deepEqual(st.messages.query(), []);
    assert.deepEqual(st.projects.all(), {});
    assert.deepEqual(st.settings.get(), defaultSettings());
    assert.equal(st.runs.nextId(), 1);
    assert.equal(st.messages.nextId(), 1);
    assert.equal(st.cursors.get("x"), 0);
  });
});

it("insert allocates increasing ids and never reuses a deleted id", async b => {
  const [a, c] = await w(b, st => [st.tasks.insert(newTask("A")), st.tasks.insert(newTask("B"))]);
  assert.equal(a!.id, 1); assert.equal(c!.id, 2);
  await w(b, st => { assert.equal(st.tasks.delete(2), true); assert.equal(st.tasks.delete(2), false); });
  const d = await w(b, st => st.tasks.insert(newTask("C")));
  assert.equal(d.id, 3);
  const r = await w(b, st => { const x = st.runs.insert(newRun(1)); return [x.id, st.runs.nextId()]; });
  assert.deepEqual(r, [1, 2]);
  const m = await w(b, st => { const x = st.messages.insert(newMsg()); return [x.id, st.messages.nextId()]; });
  assert.deepEqual(m, [1, 2]);
});

it("memories: filters, search with Turkish endings, updates, ids that are never reused", async b => {
  const mem = (text: string, extra: Partial<Memory> = {}): Omit<Memory, "id"> =>
    ({ project: "p1", kind: "decision", text, origin: "user", sources: [{ type: "message", id: 1 }], status: "active", createdAt: T0, updatedAt: T0, ...extra });
  const [a, c, d] = await w(b, st => [
    st.memories.insert(mem("Otomatik kontrol varsayılan kapalı gelsin", { pinned: true })),
    st.memories.insert(mem("Şema sürümü her PR'da bir artar", { project: "p2", kind: "constraint" })),
    st.memories.insert(mem("Giriş ekranı", { project: null, kind: "module", topic: "İstemci", origin: "agent", status: "stale", mergedInto: 1, target: { role: "worker", levels: [5, 6] }, overrides: 2 }))
  ]);
  assert.deepEqual([a!.id, c!.id, d!.id], [1, 2, 3]);
  await b.read(st => {
    assert.deepEqual(st.memories.get(3), { id: 3, ...mem("Giriş ekranı", { project: null, kind: "module", topic: "İstemci", origin: "agent", status: "stale", mergedInto: 1, target: { role: "worker", levels: [5, 6] }, overrides: 2 }) });
    assert.equal("target" in st.memories.get(1)! || "overrides" in st.memories.get(1)!, false);
    assert.deepEqual(st.memories.list().map(m => m.id), [1, 2, 3]);
    assert.deepEqual(st.memories.list({ project: null }).map(m => m.id), [3]);
    assert.deepEqual(st.memories.list({ project: "p1", status: "active", pinned: true }).map(m => m.id), [1]);
    assert.deepEqual(st.memories.list({ pinned: false }).map(m => m.id), [2, 3]);
    assert.deepEqual(st.memories.list({ kind: "constraint" }).map(m => m.id), [2]);
    assert.deepEqual(st.memories.search("KONTROLLERİ", {}).map(m => m.id), [1]);
    assert.deepEqual(st.memories.search("istemci").map(m => m.id), [3], "the topic is searched too");
    assert.deepEqual(st.memories.search("sema", { project: "p1" }), []);
    assert.deepEqual(st.memories.search('" OR * ('), [], "query syntax is not interpreted");
  });
  await w(b, st => {
    const m = st.memories.update(1, { text: "Bütçe yok", pinned: undefined })!;
    assert.equal("pinned" in m, false);
    assert.deepEqual(st.memories.update(1, { target: { role: "manager" }, overrides: 2 }), { ...m, target: { role: "manager" }, overrides: 2 });
    assert.deepEqual(st.memories.update(1, { target: undefined, overrides: undefined }), m);
    assert.equal(st.memories.update(99, { text: "x" }), undefined);
    assert.equal(st.memories.delete(3), true);
    assert.equal(st.memories.delete(3), false);
    assert.equal(st.memories.insert(mem("yeni")).id, 4);
    st.memories.insert(mem("Kart bilgisi yazılmaz"));
  });
  await b.read(st => {
    assert.deepEqual(st.memories.search("kontrol"), [], "the index follows the text");
    assert.deepEqual(st.memories.search("butce").map(m => m.id), [1]);
    assert.deepEqual(st.memories.search("kartların").map(m => m.id), [5], "a short root is found by the word with its endings");
  });
});

it("returned objects are copies", async b => {
  await w(b, st => {
    const t = st.tasks.insert(newTask("A", { skills: ["s"] }));
    t.title = "changed"; t.skills!.push("z"); t.log.push({ by: "x", at: T0, note: "n" });
    st.projects.put("p", { name: "p", path: "C:/p", git: false });
    const p = st.projects.get("p")!; p.brief = "changed";
    const s = st.settings.get(); s.parallel = 5; s.team["1"]!.model = "changed";
  });
  await b.read(st => {
    const t = st.tasks.get(1)!;
    assert.equal(t.title, "A"); assert.deepEqual(t.skills, ["s"]); assert.deepEqual(t.log, []);
    assert.equal("brief" in st.projects.get("p")!, false);
    assert.equal(st.settings.get().parallel, defaultSettings().parallel);
    assert.equal(st.settings.get().team["1"]!.model, defaultSettings().team["1"]!.model);
  });
});

it("a project's archive time is stored, and absent when not archived", async b => {
  await w(b, st => { st.projects.put("p", { name: "p", path: "C:/p", git: false, archivedAt: T0 }); });
  await b.read(st => {
    assert.equal(st.projects.get("p")!.archivedAt, T0);
    assert.equal(st.projects.all().p!.archivedAt, T0);
  });
  await w(b, st => { const p = st.projects.get("p")!; delete p.archivedAt; st.projects.put("p", p); });
  await b.read(st => {
    assert.equal("archivedAt" in st.projects.get("p")!, false);
    assert.equal("archivedAt" in st.projects.all().p!, false);
  });
});

it("update with undefined clears the field; absent keys stay; assignee null survives", async b => {
  await w(b, st => { st.tasks.insert(newTask("A", { model: "claude:opus", level: 3, priority: "high" })); });
  const t = await w(b, st => st.tasks.update(1, { model: undefined, level: 4 }));
  assert.equal("model" in t!, false); assert.equal(t!.level, 4); assert.equal(t!.priority, "high");
  await b.read(st => {
    const r = st.tasks.get(1)!;
    assert.equal("model" in r, false); assert.equal(r.level, 4); assert.equal(r.assignee, null);
  });
  assert.equal(await w(b, st => st.tasks.update(99, { level: 1 })), undefined);
  await w(b, st => { st.runs.insert(newRun(1, { pid: 7, branch: "b" })); st.runs.update(1, { pid: undefined }); });
  await b.read(st => { const r = st.runs.get(1)!; assert.equal("pid" in r, false); assert.equal(r.branch, "b"); });
});

it("message cards round-trip and can be updated", async b => {
  const card = { type: "project" as const, name: "p", path: "C:/p", brief: "b" };
  const id = await w(b, st => st.messages.insert(newMsg({ card })).id);
  await b.read(st => { assert.deepEqual(st.messages.query()[0]!.card, card); });
  const done = await w(b, st => st.messages.update(id, { card: { ...card, status: "created" }, text: "y" }));
  assert.equal(done!.card?.type === "project" && done!.card.status, "created");
  assert.equal(done!.text, "y");
  await w(b, st => { st.messages.insert(newMsg()); });
  await b.read(st => { assert.equal("card" in st.messages.query()[1]!, false); });
});

it("optional fields without a value are absent", async b => {
  await w(b, st => { st.tasks.insert(newTask("A")); st.runs.insert(newRun(1)); st.messages.insert(newMsg()); });
  await b.read(st => {
    for (const k of ["project", "priority", "level", "model", "dependsOn", "skills", "team", "attemptsSince", "triages", "triagedLog", "needsApproval"])
      assert.equal(k in st.tasks.get(1)!, false, "task." + k);
    for (const k of ["endedAt", "branch", "pid", "engine", "project", "stopped", "baseCommit"]) assert.equal(k in st.runs.get(1)!, false, "run." + k);
    for (const k of ["project", "kind"]) assert.equal(k in st.messages.query()[0]!, false, "message." + k);
  });
});

it("put keeps insertion order; delete then put appends", async b => {
  await w(b, st => {
    for (const n of ["b", "a", "c"]) st.teams.put(n, { name: n, skills: [], startAfter: [], talksTo: [], createdAt: T0 });
    st.teams.put("b", { name: "b", skills: ["x"], startAfter: [], talksTo: [], createdAt: T0 });
  });
  await b.read(st => { assert.deepEqual(Object.keys(st.teams.all()), ["b", "a", "c"]); assert.deepEqual(st.teams.get("b")!.skills, ["x"]); });
  await w(b, st => { st.teams.delete("b"); st.teams.put("b", { name: "b", skills: [], startAfter: [], talksTo: [], createdAt: T0 }); });
  await b.read(st => assert.deepEqual(Object.keys(st.teams.all()), ["a", "c", "b"]));
});

it("needsApproval round-trips and is cleared by undefined", async b => {
  const t = await w(b, st => st.tasks.insert(newTask("gated", { needsApproval: true })));
  assert.equal(t.needsApproval, true);
  assert.equal("needsApproval" in (await w(b, st => st.tasks.insert(newTask("open")))), false);
  const cleared = await w(b, st => st.tasks.update(t.id, { needsApproval: undefined }));
  assert.equal("needsApproval" in cleared!, false);
  await b.read(st => { assert.equal("needsApproval" in st.tasks.get(t.id)!, false); });
  await w(b, st => st.tasks.update(t.id, { needsApproval: true }));
  await b.read(st => { assert.equal(st.tasks.get(t.id)!.needsApproval, true); });
});

it("task log keeps order; delete task cleans dependsOn", async b => {
  await w(b, st => {
    st.tasks.insert(newTask("A"));
    st.tasks.insert(newTask("B", { dependsOn: [1] }));
    st.tasks.insert(newTask("C", { dependsOn: [1, 2] }));
    for (const n of ["one", "two", "three"]) st.tasks.addLog(1, { by: "x", at: T0, note: n });
    st.tasks.addLog(99, { by: "x", at: T0, note: "ignored" });
  });
  await b.read(st => assert.deepEqual(st.tasks.get(1)!.log.map(e => e.note), ["one", "two", "three"]));
  await w(b, st => { st.tasks.delete(1); });
  await b.read(st => {
    assert.equal("dependsOn" in st.tasks.get(2)!, false);
    assert.deepEqual(st.tasks.get(3)!.dependsOn, [2]);
    assert.deepEqual(st.tasks.list().map(t => t.id), [2, 3]);
  });
});

it("task and run filters", async b => {
  await w(b, st => {
    st.tasks.insert(newTask("A", { project: "p", team: "api" }));
    st.tasks.insert(newTask("B", { status: "done", assignee: "w1", project: "p" }));
    st.tasks.insert(newTask("C"));
    st.runs.insert(newRun(1, { project: "p", status: "running" }));
    st.runs.insert(newRun(2, { kind: "review", project: "p" }));
    st.runs.insert(newRun(1));
  });
  await b.read(st => {
    assert.deepEqual(st.tasks.list({ project: "p" }).map(t => t.id), [1, 2]);
    assert.deepEqual(st.tasks.list({ status: "todo" }).map(t => t.id), [1, 3]);
    assert.deepEqual(st.tasks.list({ assignee: null }).map(t => t.id), [1, 3]);
    assert.deepEqual(st.tasks.list({ assignee: "w1" }).map(t => t.id), [2]);
    assert.deepEqual(st.tasks.list({ team: "api", status: "todo" }).map(t => t.id), [1]);
    assert.deepEqual(st.runs.list({ taskId: 1 }).map(r => r.id), [1, 3]);
    assert.deepEqual(st.runs.list({ kind: "worker", project: "p" }).map(r => r.id), [1]);
    assert.deepEqual(st.runs.list({ status: "running" }).map(r => r.id), [1]);
  });
});

it("a throwing write commits nothing and consumes no id", async b => {
  await assert.rejects(w(b, st => { st.tasks.insert(newTask("A")); st.messages.insert(newMsg()); throw new Error("boom"); }), /boom/);
  await b.read(st => { assert.deepEqual(st.tasks.list(), []); assert.equal(st.messages.nextId(), 1); });
  assert.equal((await w(b, st => st.tasks.insert(newTask("B")))).id, 1);
});

it("a write or read started inside another write or read is rejected", async b => {
  const inner: Promise<void>[] = []; // assert.rejects attaches a handler at once, so no rejection goes unhandled
  const nest = () => { inner.push(assert.rejects(b.write("t", undefined, () => 1)), assert.rejects(b.read(() => 1))); };
  await w(b, st => { nest(); st.tasks.insert(newTask("A")); });
  await b.read(() => { nest(); });
  await Promise.all(inner);
  await b.read(st => assert.equal(st.tasks.list().length, 1, "the outer write still committed"));
  assert.equal(await b.read(() => 2), 2, "backend still usable");
});

it("many reads and writes started at once in one process all succeed", async b => {
  const jobs: Promise<unknown>[] = [];
  for (let i = 0; i < 20; i++) {
    jobs.push(b.write("w" + i, undefined, st => st.messages.insert(newMsg({ text: "c" + i }))));
    jobs.push(b.read(st => st.messages.query().length));
  }
  await Promise.all(jobs);
  await b.read(st => assert.deepEqual(st.messages.query().map(m => m.id), Array.from({ length: 20 }, (_, i) => i + 1)));
});

it("write marks the actor seen; read does not", async b => {
  await b.write("alice", "worker", () => undefined);
  await b.write("bob", undefined, () => undefined);
  await b.read(st => {
    assert.equal(st.agents.get("alice")!.role, "worker");
    assert.ok(Date.parse(st.agents.get("alice")!.lastSeen) > Date.parse(T0));
    assert.equal("role" in st.agents.get("bob")!, false);
  });
  const before = await b.read(st => st.agents.get("alice")!.lastSeen);
  await b.read(() => undefined);
  assert.equal(await b.read(st => st.agents.get("alice")!.lastSeen), before);
});

it("expired locks are invisible and deleted by write", async b => {
  await w(b, st => {
    st.locks.put("old.ts", { owner: "a", reason: "", acquiredAt: T0, expiresAt: Date.now() - 1 });
    st.locks.put("new.ts", { owner: "a", reason: "", acquiredAt: T0, expiresAt: Date.now() + 60_000 });
  });
  await b.read(st => { assert.equal(st.locks.get("old.ts"), undefined); assert.deepEqual(Object.keys(st.locks.all()), ["new.ts"]); });
  await w(b, () => undefined);
  await b.read(st => assert.deepEqual(Object.keys(st.snapshot().locks), ["new.ts"]));
});

it("cursors and settings round trip", async b => {
  await w(b, st => {
    st.cursors.set("ag", 7);
    const s = st.settings.get(); s.parallel = 3; s.team["2"] = { engine: "claude", model: "sonnet-high" }; s.managerFigma = true;
    st.settings.set(s);
  });
  await b.read(st => {
    assert.equal(st.cursors.get("ag"), 7);
    const s = st.settings.get();
    assert.equal(s.parallel, 3); assert.equal(s.team["2"]!.model, "sonnet-high"); assert.equal(s.managerFigma, true);
  });
});

it("old manager settings without an engine read as claude", async b => {
  await w(b, st => { st.settings.set({ ...st.settings.get(), manager: { model: "opus-high" } } as Settings); });
  await b.read(st => assert.deepEqual(st.settings.get().manager, { engine: "claude", model: "opus-high" }));
});

it("attempts and lastWorkerOutput", async b => {
  await w(b, st => {
    st.tasks.insert(newTask("A"));
    st.runs.insert(newRun(1, { output: "first" }));
    st.runs.insert(newRun(1, { stopped: true, output: "stopped" }));
    st.runs.insert(newRun(1, { kind: "review", output: "review" }));
    st.runs.insert(newRun(1, { output: "" }));
    st.runs.insert(newRun(2, { output: "other task" }));
  });
  await b.read(st => {
    assert.equal(st.runs.attempts(1, 0), 2);
    assert.equal(st.runs.attempts(1, 2), 1);
    assert.equal(st.runs.lastWorkerOutput(1)!.output, "stopped");
    assert.equal(st.runs.lastWorkerOutput(3), undefined);
  });
});

it("attempts count beyond the panel window", async b => {
  if (b.keep.runs <= PANEL.runs) return; // this backend keeps no more than the panel shows
  await w(b, st => {
    st.tasks.insert(newTask("A"));
    for (let i = 0; i < PANEL.runs + 50; i++) st.runs.insert(newRun(i % 10 === 0 ? 1 : 2));
  });
  await b.read(st => {
    assert.equal(st.runs.attempts(1, 0), Math.ceil((PANEL.runs + 50) / 10));
    assert.equal(st.snapshot().runs.length, PANEL.runs);
  });
});

it("caps keep the newest keep.messages and keep.runs", async b => {
  const n = 5;
  await w(b, st => {
    for (let i = 0; i < b.keep.messages + n; i++) st.messages.insert(newMsg({ text: "m" + i }));
    for (let i = 0; i < b.keep.runs + n; i++) st.runs.insert(newRun(1));
  });
  await b.read(st => {
    const ms = st.messages.query();
    assert.equal(ms.length, b.keep.messages);
    assert.equal(ms[0]!.id, n + 1); assert.equal(ms.at(-1)!.text, "m" + (b.keep.messages + n - 1));
    assert.equal(st.runs.list().length, b.keep.runs);
    assert.equal(st.runs.list()[0]!.id, n + 1);
    assert.equal(st.messages.nextId(), b.keep.messages + n + 1);
  });
});

it("snapshot keeps running runs outside the window", async b => {
  await w(b, st => {
    st.runs.insert(newRun(1, { status: "running" }));
    for (let i = 0; i < 10; i++) st.runs.insert(newRun(1));
    for (let i = 0; i < 10; i++) st.messages.insert(newMsg({ text: "m" + i }));
  });
  await b.read(st => {
    const s = st.snapshot({ messages: 3, runs: 5 });
    assert.deepEqual(s.runs.map(r => r.id), [1, 7, 8, 9, 10, 11]);
    assert.deepEqual(s.messages.map(m => m.text), ["m7", "m8", "m9"]);
  });
});

it("snapshot equals a State with the same data", async b => {
  await w(b, st => {
    st.tasks.insert(newTask("A", { log: [{ by: "x", at: T0, note: "n" }] }));
    st.runs.insert(newRun(1));
    st.messages.insert(newMsg({ project: "p", kind: "chat" }));
    st.projects.put("p", { name: "p", path: "C:/p", git: true, interview: { status: "asking", turns: [], startedAt: T0, updatedAt: T0 } });
    st.notes.put("k", { content: "c", updatedBy: "a", updatedAt: T0 });
    st.skills.put("s", { name: "s", global: false, updatedAt: T0, levels: [1, 3] });
    st.profiles.put("ide", { name: "ide", model: "m", mode: "manual", enabled: true, skills: [], useWorktree: false, extraInstructions: "", createdAt: T0 });
    st.cursors.set("ag", 1);
  });
  await b.read(st => {
    const s = st.snapshot();
    assert.deepEqual(s.tasks, st.tasks.list());
    assert.deepEqual(s.runs, st.runs.list());
    assert.deepEqual(s.messages, st.messages.query());
    assert.deepEqual(s.projects, st.projects.all());
    assert.deepEqual(s.notes, st.notes.all());
    assert.deepEqual(s.skills, st.skills.all());
    assert.deepEqual(s.profiles, st.profiles.all());
    assert.deepEqual(s.teams, {});
    assert.deepEqual(s.cursors, { ag: 1 });
    assert.deepEqual(s.settings, st.settings.get());
    assert.deepEqual(Object.keys(s.agents), ["t"]);
    assert.equal(s.nextTaskId, 2); assert.equal(s.nextRunId, 2); assert.equal(s.nextMessageId, 2);
  });
});

it("message queries", async b => {
  await w(b, st => {
    st.messages.insert(newMsg({ from: "you", to: "manager", text: "g1" }));                 // 1 general
    st.messages.insert(newMsg({ from: "manager", to: "all", text: "p1", project: "p" }));    // 2 p
    st.messages.insert(newMsg({ from: "w", to: "ag", text: "q1", project: "q" }));           // 3 q
    st.messages.insert(newMsg({ from: "ag", to: "all", text: "g2" }));                       // 4 general
    st.messages.insert(newMsg({ from: "you", to: "manager", text: "p2", project: "p", kind: "chat" })); // 5 p
  });
  await b.read(st => {
    const ids = (q: Parameters<typeof st.messages.query>[0]) => st.messages.query(q).map(m => m.id);
    assert.deepEqual(ids({}), [1, 2, 3, 4, 5]);
    assert.deepEqual(ids({ conversation: null }), [1, 4]);
    assert.deepEqual(ids({ conversation: "p" }), [2, 5]);
    assert.deepEqual(ids({ visibleTo: "p" }), [1, 2, 4, 5]);
    assert.deepEqual(ids({ afterId: 1, notFrom: "ag", toAny: ["all", "ag"] }), [2, 3]); // unreadFor("ag", 1)
    assert.deepEqual(ids({ involving: "ag" }), [2, 3, 4]);
    assert.deepEqual(ids({ minId: 2, conversation: "p" }), [2, 5]);
    assert.deepEqual(ids({ from: "you", last: 1 }), [5]);
    assert.deepEqual(ids({ last: 2 }), [4, 5]);
    assert.equal(st.messages.query({ conversation: "p" })[1]!.kind, "chat");
  });
  const m = await w(b, st => st.messages.update(1, { kind: "chat" }));
  assert.equal(m!.kind, "chat");
});

it("message query by kind", async b => {
  await w(b, st => {
    st.messages.insert(newMsg({ from: "manager", text: "a", kind: "chat" }));
    st.messages.insert(newMsg({ from: "manager", text: "b" }));
    st.messages.insert(newMsg({ from: "manager", text: "c", kind: "chat", project: "p" }));
  });
  await b.read(st => {
    assert.deepEqual(st.messages.query({ kind: "chat" }).map(m => m.id), [1, 3]);
    assert.deepEqual(st.messages.query({ kind: "chat", from: "manager", conversation: null, last: 1 }).map(m => m.id), [1]);
  });
});

it("uiLanguage: older settings without it read as tr; reading or writing settings sets the server language", async b => {
  await w(b, st => { const s: Partial<Settings> = st.settings.get(); delete s.uiLanguage; st.settings.set(s as Settings); });
  await b.read(st => assert.equal(st.settings.get().uiLanguage, "tr"));
  assert.equal(serverLocale(), "tr");
  await w(b, st => st.settings.set({ ...st.settings.get(), uiLanguage: "en" }));
  assert.equal(serverLocale(), "en");
  setLocale("tr"); // as if another process had last read an older value: the next read follows the store
  await b.read(st => assert.equal(st.settings.get().uiLanguage, "en"));
  assert.equal(serverLocale(), "en");
  await w(b, st => st.settings.set({ ...st.settings.get(), uiLanguage: "tr" }));
  assert.equal(serverLocale(), "tr");
});

/** Runs every case against `open`, each on a fresh temp folder. Returns the number of failed cases. */
export async function contract(name: string, open: (dir: string) => Backend): Promise<number> {
  let failed = 0;
  for (const [title, fn] of cases) {
    const dir = mkdtempSync(path.join(os.tmpdir(), "db-contract-"));
    const b = open(dir);
    try { await fn(b); console.log(`  ok   ${name}: ${title}`); }
    catch (e) { failed++; console.error(`  FAIL ${name}: ${title}\n       ${(e as Error).message.split("\n").join("\n       ")}`); }
    finally { try { b.close(); } catch { /* already closed */ } rmSync(dir, { recursive: true, force: true }); }
  }
  return failed;
}
