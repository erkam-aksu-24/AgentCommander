import { describe, expect, it } from "vitest";
import { answersText, cardText, PROJECT_RE, projectCard, questionsCard } from "../../src/chatcards.js";
import type { ChatProjectCard, ChatQuestionsCard, InterviewQuestion } from "../../src/store.js";

const q = (id: string, extra: Partial<InterviewQuestion> = {}): InterviewQuestion => ({
  id, header: "Dil", text: "Which language?", multi: false,
  options: [{ label: "TS", recommended: true }, { label: "Go" }], ...extra
});
const abs = (p: string) => p.startsWith("/");
const base = { name: "My Proj", path: "/work/p", brief: "Build a thing" };

describe("PROJECT_RE", () => {
  it.each(["a", "My Proj", "proj-1_x.y", "a.b", ".hidden"])("accepts %s", n => {
    expect(PROJECT_RE.test(n)).toBe(true);
  });
  it.each([".", "..", "...", " ", ". .", "", "a/b", "a\\b", "x".repeat(61), "a:b"])("rejects %j", n => {
    expect(PROJECT_RE.test(n)).toBe(false);
  });
  it("accepts exactly 60 characters", () => {
    expect(PROJECT_RE.test("x".repeat(60))).toBe(true);
  });
});

describe("questionsCard", () => {
  it("wraps valid questions", () => {
    const r = questionsCard([q("a")]);
    expect(r).toEqual({ ok: true, card: { type: "questions", questions: [q("a")] } });
  });
  it("rejects invalid input with a reason", () => {
    expect(questionsCard([])).toMatchObject({ ok: false });
    expect(questionsCard("x")).toMatchObject({ ok: false });
    expect(questionsCard([q("a", { options: [{ label: "only" }] })])).toMatchObject({ ok: false });
  });
});

describe("projectCard", () => {
  it("accepts a minimal proposal", () => {
    expect(projectCard(base, new Set(), abs)).toEqual({ ok: true, card: { type: "project", ...base } });
  });
  it("rejects dot-only and malformed names", () => {
    for (const name of [".", "..", "", "a/b", 5]) {
      expect(projectCard({ ...base, name }, new Set(), abs)).toMatchObject({ ok: false });
    }
  });
  it("needs an absolute path and a brief", () => {
    expect(projectCard({ ...base, path: "rel/p" }, new Set(), abs)).toMatchObject({ ok: false, reason: expect.stringContaining("absolute") });
    expect(projectCard({ ...base, path: "" }, new Set(), abs)).toMatchObject({ ok: false });
    expect(projectCard({ ...base, brief: "  " }, new Set(), abs)).toMatchObject({ ok: false, reason: expect.stringContaining("brief") });
  });
  it("trims fields and keeps conventions", () => {
    const r = projectCard({ ...base, name: "  P  ", conventions: " snake_case " }, new Set(), abs);
    expect(r).toMatchObject({ ok: true, card: { name: "P", conventions: "snake_case" } });
  });
  it("requirements and agents only count together", () => {
    expect(projectCard({ ...base, requirements: "R" }, new Set(), abs)).toMatchObject({ ok: false, reason: expect.stringContaining("together") });
    expect(projectCard({ ...base, agents: "A" }, new Set(), abs)).toMatchObject({ ok: false });
    const r = projectCard({ ...base, requirements: "R", agents: "A" }, new Set(), abs);
    expect(r).toMatchObject({ ok: true, card: { draft: { requirements: "R", agents: "A" } } });
  });
  it("normalizes draft teams and drops unknown skills", () => {
    const team = { name: "api", description: "d", instructions: "i", startAfter: [], talksTo: [], ownsApi: true, skills: [{ name: "known", why: "w" }, { name: "ghost", why: "w" }] };
    const r = projectCard({ ...base, requirements: "R", agents: "A", teams: [team] }, new Set(["known"]), abs);
    expect(r.ok && r.card.draft?.teams?.[0]?.skills).toEqual([{ name: "known", why: "w" }]);
  });
  it("surfaces team validation errors", () => {
    expect(projectCard({ ...base, requirements: "R", agents: "A", teams: [{ nope: 1 }] }, new Set(), abs)).toMatchObject({ ok: false });
  });
});

describe("answersText / cardText", () => {
  it("lists selections and free text, with a dash for unanswered questions", () => {
    const text = answersText([q("a"), q("b", { header: "DB" }), q("c", { header: "UI" })], [
      { questionId: "a", selected: ["TS"], other: "also Rust" },
      { questionId: "b", selected: [] }
    ]);
    expect(text).toBe("Dil: TS, also Rust\nDB: —\nUI: —");
  });

  it("describes a questions card", () => {
    const card: ChatQuestionsCard = { type: "questions", questions: [q("a", { multi: true })], answers: [] };
    const t = cardText(card);
    expect(t).toContain("[Questions for the user]");
    expect(t).toContain("(multi)");
    expect(t).toContain("TS (recommended); Go");
    expect(t).toContain("(answered)");
  });

  it("describes a project card by status", () => {
    const card: ChatProjectCard = { type: "project", ...base, draft: { requirements: "R", agents: "A", teams: [] } };
    expect(cardText(card)).toContain("draft with 0 team(s)");
    expect(cardText(card)).toContain("(waiting for the user)");
    expect(cardText({ ...card, status: "created" })).toContain("(the user created it)");
    expect(cardText({ ...card, status: "dismissed" })).toContain("(the user dismissed it)");
    expect(cardText({ type: "project", ...base })).not.toContain("draft");
  });
});
