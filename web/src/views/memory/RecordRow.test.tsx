import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Memory } from "../../api/types";

vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve(true), state: null }) }));
const { RecordRow } = await import("./RecordRow");

const record: Memory = {
  id: 4, project: null, kind: "decision", text: "Kod İngilizce yazılır", origin: "user", status: "active", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  sources: [{ type: "message", id: 12, quote: "kodu İngilizce yaz" }]
};
const html = (m: Partial<Memory> = {}, replacedBy?: { id: number }[]) => renderToStaticMarkup(<RecordRow record={{ ...record, ...m }} replacedBy={replacedBy} onChanged={() => undefined} />);

test("shows kind, origin, text, source and quote with the actions of an active record", () => {
  const h = html();
  for (const part of ["Karar", "sizden", "Kod İngilizce yazılır", "mesaj #12", "<q>kodu İngilizce yaz</q>", "Sabitle", "Düzenle", "Eskit", "Sil"]) expect(h).toContain(part);
  expect(h).toContain('aria-pressed="false"');
  expect(h).not.toContain("Elle yazıldı");
});

test("marks pinned, corrected, merged and retired records", () => {
  const h = html({ origin: "agent", pinned: true, edited: true, status: "stale", mergedInto: 9, topic: "panel" });
  for (const part of ["ajan notu", "Sabitlemeyi kaldır", "Elle yazıldı", "#9 kaydıyla birleştirildi", "Geri getir", "panel"]) expect(h).toContain(part);
  expect(h).toContain('aria-pressed="true"');
});

test("shows whom a rule is for, what it replaces and where it is replaced", () => {
  const own = html({ project: "p", kind: "constraint", target: { role: "worker", levels: [5, 6] }, overrides: 12 });
  for (const part of ["İşçiler · seviye 5, 6", "Genel #12 yerine", "Genel yap", "ve genel #12 eskir"]) expect(own).toContain(part);
  expect(html({ kind: "preference" }, [{ id: 7 }, { id: 9 }])).toContain("2 proje kuralı bunun yerine geçiyor");
});

test("only an active project rule can be made general", () => {
  for (const m of [{ kind: "preference" }, { project: "p" }, { project: "p", kind: "constraint", origin: "agent" }, { project: "p", kind: "constraint", status: "stale" }] as Partial<Memory>[]) expect(html(m)).not.toContain("Genel yap");
});
