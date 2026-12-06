import { expect, test } from "vitest";
import type { ChatProjectCard, Message } from "../api/types";
import { proposalSummary, questionsOpen } from "./cards";

const q = (id: number, extra: Partial<Message> = {}): Message => ({
  id, from: "manager", to: "all", text: "q", at: "2026-12-06T10:00:00Z",
  card: { type: "questions", questions: [{ id: "a", header: "H", text: "T", multi: false, options: [{ label: "x" }, { label: "y" }] }] },
  ...extra
});
const msg = (id: number, from: string, project?: string): Message => ({ id, from, to: "manager", text: "t", at: "2026-12-06T10:01:00Z", ...(project ? { project } : {}) });

test("questionsOpen: open until answered or the user writes in the same conversation", () => {
  expect(questionsOpen([q(1)], 0, "you")).toBe(true);
  expect(questionsOpen([q(1), msg(2, "manager")], 0, "you")).toBe(true);
  expect(questionsOpen([q(1), msg(2, "you", "other")], 0, "you")).toBe(true);
  expect(questionsOpen([q(1), msg(2, "you")], 0, "you")).toBe(false);
  const answered = q(1);
  if (answered.card?.type === "questions") answered.card.answers = [{ questionId: "a", selected: ["x"] }];
  expect(questionsOpen([answered], 0, "you")).toBe(false);
  expect(questionsOpen([msg(1, "manager")], 0, "you")).toBe(false);
});

test("proposalSummary names the draft parts", () => {
  const base: ChatProjectCard = { type: "project", name: "p", path: "C:/p", brief: "b" };
  expect(proposalSummary(base)).toBe("Klasör ve proje kaydı");
  expect(proposalSummary({ ...base, draft: { requirements: "r", agents: "a" } })).toBe("Klasör, proje kaydı ve taslak: GEREKSINIMLER.md, AGENTS.md");
  expect(proposalSummary({ ...base, draft: { requirements: "r", agents: "a", teams: [{ name: "t", description: "", instructions: "", startAfter: [], talksTo: [], ownsApi: false, skills: [] }] } })).toContain("ve 1 takım");
});
