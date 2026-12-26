import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiState } from "../../api/types";

let state: ApiState;
vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve({}), state }) }));
const { ProjectsView } = await import("./ProjectsView");

const archived = { archivedAt: "2026-01-01T00:00:00Z" };
const html = (projects: Record<string, object>, projFilter = "") => {
  state = { projects, tasks: [], runs: [] } as unknown as ApiState;
  return renderToStaticMarkup(<ProjectsView projFilter={projFilter} onShowOnBoard={() => undefined} onOpenList={() => undefined} onNew={() => undefined} />);
};

test("asks for a pick from the list when nothing is selected", () => {
  const h = html({ alpha: {} });
  expect(h).toContain("Soldaki listeden bir proje seçin.");
  expect(h).toContain("Proje listesini aç");
});

test("offers to add one when there is no active project", () => {
  for (const projects of [{}, { bravo: archived }] as Record<string, object>[]) {
    const h = html(projects);
    expect(h).toContain("Henüz proje yok.");
    expect(h).toContain("Yeni proje ekle");
  }
});

test("an archived name counts as no selection", () => {
  expect(html({ alpha: {}, bravo: archived }, "bravo")).toContain("Soldaki listeden bir proje seçin.");
});
