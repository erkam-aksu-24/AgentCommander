import { mkdtempSync, writeFileSync } from "node:fs";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkDraftTeams, checkInterviewFiles, CLAUDE_MD, conflictingTeams, draftCycle, MAX_BRIEF, normalizeDraftTeams, parseQuestions,
  readManagerJson, skillCatalog, transcript, validateAnswers, validateTurn, writeInterviewFiles
} from "../../src/interview.js";
import type { DraftTeam, Interview, InterviewQuestion } from "../../src/store.js";

const opt = (label: string, extra: object = {}) => ({ label, ...extra });
const rawQ = (id: string, extra: Record<string, unknown> = {}) => ({ id, header: "H", text: "T?", multi: false, options: [opt("A"), opt("B")], ...extra });
const dt = (name: string, extra: Partial<DraftTeam> = {}): DraftTeam => ({ name, description: "", instructions: "", startAfter: [], talksTo: [], ownsApi: false, skills: [], ...extra });
const tmp = () => mkdtempSync(path.join(os.tmpdir(), "ac-iv-"));

describe("readManagerJson", () => {
  it("parses plain JSON objects", () => {
    expect(readManagerJson('{"kind":"ready"}')).toEqual({ kind: "ready" });
  });
  it("returns null for empty or non-object text", () => {
    expect(readManagerJson("  ")).toBeNull();
    expect(readManagerJson("[1,2]")).toBeNull();
    expect(readManagerJson("no json here")).toBeNull();
  });
  it("unwraps structured_output and result envelopes", () => {
    expect(readManagerJson(JSON.stringify({ type: "result", structured_output: { kind: "ready" } }))).toEqual({ kind: "ready" });
    expect(readManagerJson(JSON.stringify({ type: "result", result: 'text {"kind":"ready"}' }))).toEqual({ kind: "ready" });
    expect(readManagerJson(JSON.stringify({ type: "result", result: "nothing" }))).toBeNull();
  });
  it("falls back to the last balanced object in prose, honouring braces inside strings", () => {
    expect(readManagerJson('here: {"a":1} and then {"kind":"questions","x":"}{"}')).toEqual({ kind: "questions", x: "}{" });
  });
});

describe("parseQuestions", () => {
  it("normalizes and trims", () => {
    const r = parseQuestions([rawQ(" a ", { header: "x".repeat(30), options: [opt(" A ", { description: " d ", recommended: true }), opt("B")] })]);
    expect(r.ok && r.questions[0]).toEqual({ id: "a", header: "x".repeat(12), text: "T?", multi: false, options: [{ label: "A", description: "d", recommended: true }, { label: "B" }] });
  });
  it.each([
    ["no questions", []],
    ["too many questions", [1, 2, 3, 4, 5].map(i => rawQ("q" + i))],
    ["duplicate ids", [rawQ("a"), rawQ("a")]],
    ["blank id", [rawQ(" ")]],
    ["missing multi", [rawQ("a", { multi: undefined })]],
    ["one option", [rawQ("a", { options: [opt("A")] })]],
    ["five options", [rawQ("a", { options: ["1", "2", "3", "4", "5"].map(l => opt(l)) })]],
    ["duplicate labels", [rawQ("a", { options: [opt("A"), opt("A")] })]],
    ["two recommended", [rawQ("a", { options: [opt("A", { recommended: true }), opt("B", { recommended: true })] })]],
    ["non-string description", [rawQ("a", { options: [opt("A", { description: 5 }), opt("B")] })]],
    ["not an array", "x"]
  ])("rejects %s", (_n, raw) => {
    expect(parseQuestions(raw)).toMatchObject({ ok: false });
  });
});

describe("draft teams", () => {
  const skills = new Set(["s1", "s2"]);
  it("normalizes: unknown skills dropped, self/unknown startAfter removed", () => {
    const r = normalizeDraftTeams([
      { name: "api", startAfter: ["api", "ghost", "db", "db"], talksTo: ["db"], skills: [{ name: "s1", why: "w" }, { name: "zz", why: "w" }, { name: "s1", why: "dup" }] },
      { name: "db" }
    ], skills);
    expect(r.ok && r.teams[0]).toMatchObject({ startAfter: ["db"], talksTo: ["db"], skills: [{ name: "s1", why: "w" }] });
  });
  it("rejects empty, too many, duplicate, invalid names and cycles", () => {
    expect(normalizeDraftTeams([], skills)).toMatchObject({ ok: false });
    expect(normalizeDraftTeams(Array.from({ length: 7 }, (_, i) => ({ name: "t" + i })), skills)).toMatchObject({ ok: false });
    expect(normalizeDraftTeams([{ name: "a" }, { name: "a" }], skills)).toMatchObject({ ok: false, reason: expect.stringContaining("duplicate") });
    expect(normalizeDraftTeams([{ name: "a/b" }], skills)).toMatchObject({ ok: false });
    expect(normalizeDraftTeams([{ name: "a", startAfter: ["b"] }, { name: "b", startAfter: ["a"] }], skills)).toMatchObject({ ok: false, reason: "startAfter cycle" });
  });
  it("draftCycle", () => {
    expect(draftCycle([dt("a", { startAfter: ["b"] }), dt("b", { startAfter: ["c"] }), dt("c", { startAfter: ["a"] })])).toBe(true);
    expect(draftCycle([dt("a", { startAfter: ["b"] }), dt("b")])).toBe(false);
  });
  it("checkDraftTeams is strict and Turkish", () => {
    expect(checkDraftTeams([{ name: "a", skills: [{ name: "ghost", why: "" }] }], { s1: {} })).toEqual({ ok: false, error: "Bilinmeyen beceri: ghost" });
    expect(checkDraftTeams("x", {})).toEqual({ ok: false, error: "Geçersiz takım listesi." });
    expect(checkDraftTeams([], {})).toMatchObject({ ok: true, teams: [] });
    const many = Array.from({ length: 13 }, (_, i) => ({ name: "s" + i, why: "" }));
    const sk = Object.fromEntries(many.map(m => [m.name, {}]));
    expect(checkDraftTeams([{ name: "a", skills: many }], sk)).toMatchObject({ ok: false, error: expect.stringContaining("12") });
  });
  it("conflictingTeams lists existing names not in overwrite", () => {
    expect(conflictingTeams({ a: {}, b: {}, c: undefined }, [dt("a"), dt("b"), dt("c"), dt("d")], ["b"])).toEqual(["a"]);
  });
});

describe("skillCatalog", () => {
  it("sorts by name and clips descriptions", () => {
    const out = skillCatalog({ z: { name: "zeta" }, a: { name: "alpha", description: "  long\n text " + "x".repeat(200) } });
    const [first, second] = out.split("\n");
    expect(first!.startsWith("alpha — long text xxx")).toBe(true);
    expect(first!.length).toBe("alpha — ".length + 100);
    expect(second).toBe("zeta");
  });
});

describe("validateTurn", () => {
  const draft = { brief: " b ", conventions: "c", requirements: "r", agents: "a" };
  it("accepts ready and questions when not drafting", () => {
    expect(validateTurn({ kind: "ready" }, false)).toEqual({ ok: true, value: { kind: "ready" } });
    expect(validateTurn({ kind: "questions", questions: [rawQ("a")] }, false)).toMatchObject({ ok: true, value: { kind: "questions" } });
  });
  it("demands a draft when mustDraft", () => {
    expect(validateTurn({ kind: "ready" }, true)).toMatchObject({ ok: false });
    expect(validateTurn({ kind: "questions", questions: [rawQ("a")] }, true)).toMatchObject({ ok: false });
  });
  it("validates draft fields and caps the brief", () => {
    const r = validateTurn({ kind: "draft", draft: { ...draft, brief: "x".repeat(MAX_BRIEF + 5) } }, true);
    expect(r.ok && r.value.kind === "draft" && r.value.draft.brief.length).toBe(MAX_BRIEF);
    expect(validateTurn({ kind: "draft", draft: { ...draft, agents: " " } }, true)).toMatchObject({ ok: false, reason: "draft.agents must be a non-empty string" });
    expect(validateTurn({ kind: "draft" }, true)).toMatchObject({ ok: false });
  });
  it("treats an empty teams array as no proposal, and validates real ones", () => {
    const empty = validateTurn({ kind: "draft", draft: { ...draft, teams: [] } }, true);
    expect(empty.ok && empty.value.kind === "draft" && empty.value.draft.teams).toBeUndefined();
    expect(validateTurn({ kind: "draft", draft: { ...draft, teams: [{ name: "a/b" }] } }, true)).toMatchObject({ ok: false });
    expect(validateTurn({ kind: "draft", draft: { ...draft, teams: [{ name: "api" }] } }, true)).toMatchObject({ ok: true });
  });
  it("a draft when none is wanted becomes ready; garbage is rejected", () => {
    expect(validateTurn({ kind: "draft", draft }, false)).toEqual({ ok: true, value: { kind: "ready" } });
    expect(validateTurn({ kind: "other" }, false)).toMatchObject({ ok: false });
    expect(validateTurn(null, false)).toMatchObject({ ok: false });
    expect(validateTurn([], false)).toMatchObject({ ok: false });
  });
});

describe("validateAnswers", () => {
  const qs: InterviewQuestion[] = [
    { id: "a", header: "A", text: "?", multi: false, options: [opt("x"), opt("y")] },
    { id: "b", header: "B", text: "?", multi: true, options: [opt("x"), opt("y")] }
  ];
  it("accepts complete answers (trimming other)", () => {
    const r = validateAnswers(qs, [{ questionId: "a", selected: ["x"] }, { questionId: "b", selected: ["x", "y"], other: " more " }], false);
    expect(r).toEqual({ ok: true, value: [{ questionId: "a", selected: ["x"] }, { questionId: "b", selected: ["x", "y"], other: "more" }] });
  });
  it("a free answer alone satisfies a question", () => {
    expect(validateAnswers(qs, [{ questionId: "a", selected: [], other: "free" }, { questionId: "b", selected: ["y"] }], false)).toMatchObject({ ok: true });
  });
  it("requires every question unless finishing", () => {
    expect(validateAnswers(qs, [{ questionId: "a", selected: ["x"] }], false)).toEqual({ ok: false, error: "Bütün soruları cevaplayın." });
    expect(validateAnswers(qs, [{ questionId: "a", selected: [] }, { questionId: "b", selected: ["x"] }], false)).toMatchObject({ ok: false });
    expect(validateAnswers(qs, [{ questionId: "a", selected: ["x"] }], true)).toMatchObject({ ok: true });
    expect(validateAnswers(qs, [], true)).toMatchObject({ ok: true, value: [] });
  });
  it.each([
    ["not an array", "x"],
    ["unknown question", [{ questionId: "zz", selected: [] }]],
    ["duplicate answer", [{ questionId: "a", selected: ["x"] }, { questionId: "a", selected: ["y"] }]],
    ["unknown option", [{ questionId: "a", selected: ["nope"] }]],
    ["repeated option", [{ questionId: "b", selected: ["x", "x"] }]],
    ["two picks on single choice", [{ questionId: "a", selected: ["x", "y"] }]],
    ["non-array selected", [{ questionId: "a", selected: "x" }]],
    ["non-string other", [{ questionId: "a", selected: ["x"], other: 3 }]]
  ])("rejects %s", (_n, a) => {
    expect(validateAnswers(qs, a, true)).toEqual({ ok: false, error: "Geçersiz cevap." });
  });
});

describe("transcript", () => {
  it("renders turns with answers and options", () => {
    const iv: Interview = {
      status: "asking", startedAt: "", updatedAt: "",
      turns: [
        { questions: [{ id: "a", header: "Dil", text: "Which?", multi: true, options: [opt("TS", { recommended: true, description: "typed" }), opt("Go")] }], answers: [{ questionId: "a", selected: ["TS"], other: "and Rust" }] },
        { questions: [{ id: "b", header: "DB", text: "Store?", multi: false, options: [opt("A"), opt("B")] }] }
      ]
    };
    const t = transcript(iv);
    expect(t).toContain("Turn 1\n- [Dil] Which? (multi)\n  Options: TS (recommended) — typed; Go\n  Answer: TS; Other: and Rust");
    expect(t).toContain("Turn 2");
    expect(t).toContain("Answer: (none)");
    expect(transcript({ ...iv, turns: [] })).toBe("");
  });
});

describe("interview files", () => {
  const draft = { brief: "b", conventions: "c", requirements: "REQ", agents: "AG" };
  it("reports a missing folder or a file instead of a folder", async () => {
    const dir = tmp();
    expect(await checkInterviewFiles(path.join(dir, "nope"), [])).toEqual({ ok: false, missing: true });
    writeFileSync(path.join(dir, "f"), "x");
    expect(await checkInterviewFiles(path.join(dir, "f"), [])).toEqual({ ok: false, missing: true });
    expect(await writeInterviewFiles(path.join(dir, "nope"), draft, [])).toEqual({ ok: false, missing: true });
  });
  it("writes the three files in an empty folder", async () => {
    const dir = tmp();
    expect(await writeInterviewFiles(dir, draft, [])).toEqual({ ok: true });
    expect(await fs.readFile(path.join(dir, "GEREKSINIMLER.md"), "utf8")).toBe("REQ");
    expect(await fs.readFile(path.join(dir, "AGENTS.md"), "utf8")).toBe("AG");
    expect(await fs.readFile(path.join(dir, "CLAUDE.md"), "utf8")).toBe(CLAUDE_MD);
  });
  it("never overwrites existing files unless listed", async () => {
    const dir = tmp();
    writeFileSync(path.join(dir, "AGENTS.md"), "mine");
    expect(await writeInterviewFiles(dir, draft, [])).toEqual({ ok: false, exists: ["AGENTS.md"] });
    expect(await fs.readFile(path.join(dir, "AGENTS.md"), "utf8")).toBe("mine");
    await expect(fs.access(path.join(dir, "GEREKSINIMLER.md"))).rejects.toThrow();
    expect(await writeInterviewFiles(dir, draft, ["AGENTS.md"])).toEqual({ ok: true });
    expect(await fs.readFile(path.join(dir, "AGENTS.md"), "utf8")).toBe("AG");
  });
});
