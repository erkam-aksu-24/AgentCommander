import { expect, test } from "vitest";
import type { DraftTeam, Interview, InterviewQuestion } from "../api/types";
import { addTeamSkill, allAnswered, answerSummary, answersBody, draftTeamProblems, emptyDraftTeam, interviewStatusText, pickOption, removeDraftTeam, renameDraftTeam, setOther } from "./interview";

const single: InterviewQuestion = { id: "a", header: "Kullanıcı", text: "Kim?", multi: false, options: [{ label: "Ben" }, { label: "Ekip", recommended: true }] };
const multi: InterviewQuestion = { id: "b", header: "Özellik", text: "Ne?", multi: true, options: [{ label: "X" }, { label: "Y" }, { label: "Z" }] };

test("pickOption single replaces and clears other", () => {
  let d = setOther({}, single, "kendim");
  d = pickOption(d, single, "Ekip");
  expect(d.a).toEqual({ selected: ["Ekip"], other: "" });
  expect(pickOption(d, single, "Ben").a.selected).toEqual(["Ben"]);
});

test("pickOption multi toggles in option order", () => {
  let d = pickOption({}, multi, "Z"); d = pickOption(d, multi, "X");
  expect(d.b.selected).toEqual(["X", "Z"]);
  expect(pickOption(d, multi, "X").b.selected).toEqual(["Z"]);
});

test("setOther on single clears the selection only when text is non-blank", () => {
  const d = pickOption({}, single, "Ben");
  expect(setOther(d, single, "   ").a.selected).toEqual(["Ben"]);
  expect(setOther(d, single, "Bir okul").a).toEqual({ selected: [], other: "Bir okul" });
});

test("allAnswered and answersBody", () => {
  let d = pickOption({}, single, "Ben");
  expect(allAnswered([single, multi], d)).toBe(false);
  d = setOther(d, multi, " liste ");
  expect(allAnswered([single, multi], d)).toBe(true);
  expect(answersBody([single, multi], d)).toEqual([{ questionId: "a", selected: ["Ben"] }, { questionId: "b", selected: [], other: "liste" }]);
});

test("answerSummary and status text", () => {
  expect(answerSummary(multi, { questionId: "b", selected: ["X", "Z"], other: "W" })).toBe("X, Z; Diğer: W");
  expect(answerSummary(single, undefined)).toBe("(cevapsız)");
  const iv = { status: "asking", turns: [{ questions: [single] }, { questions: [multi] }], startedAt: "", updatedAt: "" } as Interview;
  expect(interviewStatusText(iv)).toBe("2. tur · soru bekliyor");
  expect(interviewStatusText({ ...iv, status: "thinking" })).toBe("düşünüyor…");
  expect(interviewStatusText({ ...iv, status: "draft" })).toBe("taslak hazır");
  expect(interviewStatusText({ ...iv, status: "error" })).toBe("hata");
});

const T = (name: string, extra: Partial<DraftTeam> = {}): DraftTeam => ({ name, description: "", instructions: "", startAfter: [], talksTo: [], ownsApi: false, skills: [], ...extra });
test("removeDraftTeam drops references", () => {
  const r = removeDraftTeam([T("a"), T("b", { startAfter: ["a"], talksTo: ["a"] })], 0);
  expect(r).toEqual([T("b")]);
});
test("removeDraftTeam by index keeps duplicate team and references", () => {
  const r = removeDraftTeam(
    [T("a", { description: "first" }), T("a", { description: "second" }), T("b", { startAfter: ["a"], talksTo: ["a"] })],
    0,
  );
  expect(r).toEqual([T("a", { description: "second" }), T("b", { startAfter: ["a"], talksTo: ["a"] })]);
});
test("renameDraftTeam updates references", () => {
  expect(renameDraftTeam([T("a"), T("b", { startAfter: ["a"] })], "a", "c")).toEqual([T("c"), T("b", { startAfter: ["c"] })]);
});
test("renameDraftTeam leaves references unchanged when target name exists", () => {
  expect(renameDraftTeam([T("api"), T("api2"), T("C", { startAfter: ["api2"] })], "api2", "api"))
    .toEqual([T("api"), T("api"), T("C", { startAfter: ["api2"] })]);
});
test("addTeamSkill caps at 12 and skips duplicates", () => {
  let t = T("a");
  for (let i = 0; i < 14; i++) t = addTeamSkill(t, "s" + i);
  expect(t.skills.length).toBe(12);
  expect(addTeamSkill(t, "s0")).toBe(t);
});
test("emptyDraftTeam picks a free name", () => {
  expect(emptyDraftTeam([T("takim1")]).name).toBe("takim2");
});
test("draftTeamProblems", () => {
  expect(draftTeamProblems([T("a"), T("b")])).toEqual([]);
  expect(draftTeamProblems([T("a/b")])).toEqual(["Takım adı geçersiz: a/b"]);
  expect(draftTeamProblems([T("a"), T("a")])).toEqual(["Aynı adda iki takım: a"]);
  expect(draftTeamProblems([T("a", { startAfter: ["b"] }), T("b", { startAfter: ["a"] })])).toEqual(["Başlama sırası döngü oluşturuyor."]);
  expect(draftTeamProblems(Array.from({ length: 7 }, (_, i) => T("t" + i)))).toEqual(["En çok 6 takım."]);
});
