import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiState } from "../api/types";

let state: ApiState;
vi.mock("../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve({}), state }) }));
vi.mock("../components/Toast", () => ({ useToast: () => () => undefined }));
const { ProjectPanel } = await import("./ProjectPanel");

const archived = { archivedAt: "2026-01-01T00:00:00Z" };
const use = (projects: Record<string, object>) => {
  state = { projects, tasks: [{ id: 1, project: "alpha" }, { id: 2, project: "alpha" }] } as unknown as ApiState;
};
const html = (projFilter = "") => renderToStaticMarkup(<ProjectPanel projFilter={projFilter} onPick={() => undefined} onNew={() => undefined} />);

test("lists the add button, all projects and the active ones, then the closed archive", () => {
  use({ alpha: {}, bravo: archived, charlie: {} });
  const h = html();
  const at = ["Yeni proje ekle", "Tüm projeler", ">alpha<", ">charlie<", "<details", "Arşiv (1)", ">bravo<"].map(x => h.indexOf(x));
  expect(at.every(i => i >= 0)).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(h).not.toContain("<details open");
  expect(h).toContain('id="projects-panel"');
  expect(h).toContain('aria-label="alpha işlemleri"');
  expect(h).toContain('aria-label="bravo işlemleri"');
  expect(h).toMatch(/>alpha<\/span><span class="cnt">2</);
});

test("an archived row has no name button", () => {
  use({ bravo: archived });
  expect(html()).not.toMatch(/<button[^>]*><span[^>]*>bravo</);
});

test("marks exactly the selected row, and 'all' when nothing valid is chosen", () => {
  use({ alpha: {}, bravo: archived, charlie: {} });
  const current = (f: string) => [...html(f).matchAll(/aria-current="true"[^>]*><span[^>]*>([^<]*)</g)].map(m => m[1]);
  expect(current("alpha")).toEqual(["alpha"]);
  expect(current("")).toEqual(["Tüm projeler"]);
  expect(current("bravo")).toEqual(["Tüm projeler"]);
});

test("leaves the archive out when it is empty", () => {
  use({ alpha: {} });
  expect(html()).not.toContain("Arşiv");
});
