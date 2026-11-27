import { expect, test } from "vitest";
import type { Interview, InterviewQuestion } from "../api/types";
import { allAnswered, answerSummary, answersBody, interviewStatusText, pickOption, setOther } from "./interview";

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
