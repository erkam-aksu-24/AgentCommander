import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Memory } from "../../api/types";

vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve(true), state: null }) }));
const { GeneralRules } = await import("./GeneralRules");
const { TargetPicker } = await import("./TargetPicker");

const rule = (id: number, text: string, o: Partial<Memory> = {}): Memory => ({ id, project: null, kind: "preference", text, origin: "user", status: "active", createdAt: "", updatedAt: "", sources: [{ type: "panel", id: 0 }], ...o });
const html = (rules: Memory[], replacedBy = {}) => renderToStaticMarkup(<GeneralRules rules={rules} replacedBy={replacedBy} project="shop" onReplace={() => undefined} onChanged={() => undefined} />);

test("lists the general rules with their room, their target and what replaces them in the project", () => {
  const h = html([rule(3, "Kısa rapor", { target: { role: "manager" } }), rule(4, "Türkçe yorum")], { 4: [{ id: 9 }] });
  for (const part of ["2/20 kural · 22/1800 karakter", "Üst ajan", "Bu projede yerine #9 geçerli", "Yalnızca bu proje"]) expect(h).toContain(part);
  expect(h.match(/>Bu projede farklı</g)).toHaveLength(1); // the replaced one has its own rule already
  expect(h.match(/memtext off/g)).toHaveLength(1);
  const partly = html([rule(4, "Türkçe yorum")], { 4: [{ id: 9, target: { role: "worker", levels: [5] } }] });
  expect(partly).toContain("Bu projede yerine #9 (İşçiler · seviye 5) geçerli");
  expect(partly).not.toContain("memtext off"); // it still applies to everybody else
  expect(html([])).toContain("Henüz genel kural yok.");
});

test("asks for the levels only when the rule is for some of them", () => {
  const picker = (value?: Memory["target"]) => renderToStaticMarkup(<TargetPicker value={value} onChange={() => undefined} />);
  expect(picker()).not.toContain("checkbox");
  expect(picker({ role: "worker" })).not.toContain("checkbox");
  expect(picker({ role: "worker", levels: [2] }).match(/checked=""/g)).toHaveLength(1);
});
