import { describe, expect, it } from "vitest";
import { storeOf } from "../../src/db/memory.js";
import { PREFERENCES_COUNT_MAX, PREFERENCES_MAX } from "../../src/memory-config.js";
import { addMemory, moveRule, pickMemories } from "../../src/memory.js";
import { generalFits, namesProject, parseTarget, reaches, rulesFor, type Reader } from "../../src/memory-rules.js";
import { emptyState, type Memory } from "../../src/store.js";

const MANAGER: Reader = { role: "manager" }, worker = (level: number): Reader => ({ role: "worker", level });

function setup() {
  const s = emptyState();
  s.projects.shop = { id: "id-shop", name: "shop", path: "C:\\Work\\Shop", git: true };
  s.projects.blog = { id: "id-blog", name: "My Blog", path: "/w/blog", git: true };
  const st = storeOf(s);
  const add = (project: string | null, text: string, o: Partial<Memory> = {}) =>
    addMemory(st, { project, kind: project === null ? "preference" : "constraint", text, origin: "user", sources: [{ type: "message", id: 1 }], ...o })!;
  const inForce = (scope: string | null, reader: Reader) => { const r = rulesFor(st, scope, reader); return [...r.project, ...r.general].map(m => m.text); };
  return { st, add, inForce };
}

describe("who a rule is for", () => {
  it("everyone, one role, or workers with a task of some levels", () => {
    const readers = [MANAGER, worker(2), worker(5)];
    expect(readers.map(r => reaches({}, r))).toEqual([true, true, true]);
    expect(readers.map(r => reaches({ target: { role: "manager" } }, r))).toEqual([true, false, false]);
    expect(readers.map(r => reaches({ target: { role: "worker" } }, r))).toEqual([false, true, true]);
    expect(readers.map(r => reaches({ target: { role: "worker", levels: [5, 6] } }, r))).toEqual([false, false, true]);
  });
  it("reads a target from outside", () => {
    expect([undefined, null].map(parseTarget)).toEqual([undefined, undefined]);
    expect(parseTarget({ role: "manager", levels: [1] })).toEqual({ role: "manager" });
    expect(parseTarget({ role: "worker", levels: [6, 5, 5] })).toEqual({ role: "worker", levels: [5, 6] });
    expect(parseTarget({ role: "worker", levels: [1, 2, 3, 4, 5, 6] })).toEqual({ role: "worker" });
    for (const bad of ["manager", 5, {}, { role: "boss" }, { role: "worker", levels: [] }, { role: "worker", levels: [7] }, { role: "worker", levels: ["5"] }, { role: "worker", levels: 5 }]) expect(parseTarget(bad)).toBeNull();
  });
  it("a prompt leaves out rules for somebody else, pinned and matching ones too", () => {
    const { st, add } = setup();
    add(null, "Plan önce bana sorulur", { target: { role: "manager" }, pinned: true });
    add("id-shop", "Ödeme kodu iki kez okunur", { target: { role: "worker", levels: [5] }, pinned: true });
    const pick = (reader: Reader) => pickMemories(st, { project: "shop", about: "ödeme kodu", budget: 5000, reader }).map(m => m.text);
    expect([pick(MANAGER), pick(worker(5)), pick(worker(2))]).toEqual([["Plan önce bana sorulur"], ["Ödeme kodu iki kez okunur"], []]);
  });
});

describe("a project rule in place of a general one", () => {
  it("applies in that project only, and only for the readers it reaches", () => {
    const { add, inForce } = setup();
    const general = add(null, "Yorumlar Türkçe yazılır");
    add("id-shop", "Yorumlar İngilizce yazılır", { overrides: general.id, target: { role: "worker" } });
    expect(inForce("id-shop", worker(3))).toEqual(["Yorumlar İngilizce yazılır"]);
    expect(inForce("id-shop", MANAGER)).toEqual(["Yorumlar Türkçe yazılır"]);
    expect(inForce("id-blog", worker(3))).toEqual(["Yorumlar Türkçe yazılır"]);
    expect(inForce(null, MANAGER)).toEqual(["Yorumlar Türkçe yazılır"]);
  });
  it("ends when the project rule is retired, and what an agent noted never replaces a rule", () => {
    const { st, add, inForce } = setup();
    const general = add(null, "Kısa rapor");
    const own = add("id-shop", "Uzun rapor", { overrides: general.id });
    st.memories.update(own.id, { status: "stale" });
    add("id-shop", "Rapor yok", { overrides: general.id, origin: "agent" });
    expect(inForce("id-shop", MANAGER)).toEqual(["Kısa rapor"]);
  });
  it("said again with the same words, the link and the target are added to the record there is", () => {
    const { add } = setup();
    const general = add(null, "Kısa rapor"), own = add("id-shop", "Uzun rapor");
    expect(add("id-shop", "Uzun rapor", { overrides: general.id, target: { role: "manager" } })).toMatchObject({ id: own.id, overrides: general.id, target: { role: "manager" } });
  });
});

describe("room for general rules", () => {
  it("is limited in number and in length", () => {
    const { st, add } = setup();
    for (let i = 0; i < PREFERENCES_COUNT_MAX - 1; i++) add(null, "k" + i);
    const last = add(null, "son");
    expect(generalFits(st, "a")).toBe(false);
    expect(add(null, "bir fazla")).toBeNull();
    expect(add(null, "son").id).toBe(last.id); // nothing new
    expect(add("id-shop", "proje kuralı")).not.toBeNull();
    expect(generalFits(st, "daha uzun", [last])).toBe(true);
    st.memories.update(last.id, { status: "stale" });
    expect(generalFits(st, "x".repeat(PREFERENCES_MAX))).toBe(false);
    expect(add(null, "yer açıldı")).not.toBeNull();
  });
  it("records from before the limit stay, and can be made shorter", () => {
    const { st } = setup();
    const old = Array.from({ length: PREFERENCES_COUNT_MAX + 5 }, (_, i) => st.memories.insert({ project: null, kind: "preference", text: `${i} `.padEnd(100, "t"), origin: "user", sources: [{ type: "message", id: 1 }], status: "active", createdAt: "", updatedAt: "" }));
    expect(generalFits(st, "t".repeat(90), [old[0]!])).toBe(true);
    expect(generalFits(st, "t".repeat(110), [old[0]!])).toBe(false);
  });
});

describe("moving a rule", () => {
  it("between one project and all of them, keeping its id", () => {
    const { st, add, inForce } = setup();
    const m = add("id-shop", "Testler önce yazılır", { target: { role: "worker" } });
    expect(moveRule(st, m, null)).toBeNull();
    expect(st.memories.get(m.id)).toMatchObject({ project: null, kind: "preference", target: { role: "worker" } });
    expect(inForce("id-blog", worker(1))).toEqual(["Testler önce yazılır"]);
    expect(moveRule(st, st.memories.get(m.id)!, null)).toBeNull(); // nothing to do
    const other = add("id-blog", "Test yazılmaz", { overrides: m.id });
    expect(moveRule(st, st.memories.get(m.id)!, "id-shop")).toBeNull();
    expect(st.memories.get(m.id)).toMatchObject({ project: "id-shop", kind: "constraint" });
    expect("overrides" in st.memories.get(other.id)!).toBe(false);
  });
  it("takes in a rule that says the same", () => {
    const { st, add } = setup();
    const a = add("id-shop", "Kısa rapor"), b = add("id-blog", "Kısa rapor", { sources: [{ type: "message", id: 2 }] });
    moveRule(st, a, null);
    expect(moveRule(st, b, null)).toBeNull();
    expect(st.memories.get(b.id)).toMatchObject({ status: "stale", mergedInto: a.id });
    expect(st.memories.get(a.id)!.sources.map(s => s.id)).toEqual([1, 2]);
  });
  it("made general, it retires the general rule it replaced, for the other projects too", () => {
    const { st, add, inForce } = setup();
    const old = add(null, "Yorumlar Türkçe yazılır"), own = add("id-shop", "Yorumlar İngilizce yazılır", { overrides: old.id }), other = add("id-blog", "Yorum yazılmaz", { overrides: old.id });
    expect(moveRule(st, own, null)).toBeNull();
    expect(st.memories.get(old.id)).toMatchObject({ status: "stale", mergedInto: own.id });
    expect("overrides" in st.memories.get(own.id)!).toBe(false);
    expect(st.memories.get(other.id)!.overrides).toBe(own.id);
    expect(inForce("id-shop", MANAGER)).toEqual(["Yorumlar İngilizce yazılır"]);
    expect(inForce("id-blog", MANAGER)).toEqual(["Yorum yazılmaz"]);
  });
  it("is refused when the text belongs to one project, is too long, has no room, or is no rule", () => {
    const { st, add } = setup();
    const move = (text: string, o: Partial<Memory> = {}) => moveRule(st, add("id-shop", text, o), null);
    expect(move("My blog için kısa yaz")).toBe("namesProject");
    expect(move("a".repeat(301))).toBe("long");
    expect(move("Karar", { kind: "decision" })).toBe("notRule");
    expect(move("Ajanın notu", { origin: "agent" })).toBe("notRule");
    expect(moveRule(st, add("id-shop", "Kural"), "id-blog")).toBe("notRule");
    for (let i = 0; i < PREFERENCES_COUNT_MAX; i++) add(null, "k" + i);
    expect(move("Bir tane daha")).toBe("full");
    expect(st.memories.list({ project: null })).toHaveLength(PREFERENCES_COUNT_MAX);
  });
});

it("a text that names a project, its folder or a task cannot be general", () => {
  const projects = [{ name: "shop", path: "C:\\Work\\Shop" }, { name: "My Blog", path: "/w/blog/" }];
  for (const text of ["Shop'ta yorum yazma", "MY BLOG hep kısa", "c:/work/shop altına yaz", "/w/blog/src dışına çıkma", "#TSK-012 gibi yap", "#12 bitince sor"]) expect(namesProject(text, projects)).toBe(true);
  for (const text of ["Workshop notları kısa olur", "Blog yazısı ekleme", "Önce rapor sun", "C# kodunda yorum yaz"]) expect(namesProject(text, projects)).toBe(false);
  expect(namesProject("Önce rapor sun", [{ name: "kök", path: "/" }])).toBe(false);
});
