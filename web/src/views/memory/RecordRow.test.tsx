import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Memory } from "../../api/types";

vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve(true), state: null }) }));
const { RecordRow } = await import("./RecordRow");

const record: Memory = {
  id: 4, project: null, kind: "decision", text: "Kod İngilizce yazılır", origin: "user", status: "active", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
  sources: [{ type: "message", id: 12, quote: "kodu İngilizce yaz" }]
};
const html = (m: Partial<Memory> = {}) => renderToStaticMarkup(<RecordRow record={{ ...record, ...m }} onChanged={() => undefined} />);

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
