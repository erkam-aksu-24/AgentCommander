// @vitest-environment happy-dom
import { act } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApiState } from "../api/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let state: ApiState, accepts: boolean, root: Root, host: HTMLElement;
/** Stands in for the server: changes the list the way the real one does (the new list is drawn before the answer), or refuses. */
const request = (url: string, { name, on }: { name: string; on?: boolean }) => {
  if (!accepts) return Promise.resolve(null);
  const projects = { ...state.projects } as Record<string, object>;
  if (url.endsWith("/delete")) delete projects[name];
  else projects[name] = on ? { archivedAt: "2026-01-01T00:00:00Z" } : {};
  state = { ...state, projects } as ApiState;
  flushSync(render);
  return Promise.resolve({});
};
vi.mock("../api/AppState", () => ({ useApp: () => ({ act: request, state }) }));
vi.mock("../components/Toast", () => ({ useToast: () => () => undefined }));
vi.mock("../components/Confirm", () => ({ useConfirm: () => () => Promise.resolve(true) }));
const { ProjectPanel } = await import("./ProjectPanel");

const render = () => { root.render(<ProjectPanel projFilter="alpha" onPick={() => undefined} onNew={() => undefined} />); };
const menuButton = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name} işlemleri"]`);
/** Opens the row's menu, picks the item and waits for the frame in which the panel moves the focus. */
const choose = async (name: string, label: string) => {
  act(() => { menuButton(name)!.click(); });
  const item = [...host.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find(b => b.textContent === label)!;
  await act(async () => {
    item.click();
    await new Promise(done => setTimeout(done, 100));
  });
};
const selectedRow = () => host.querySelector("[aria-current=true]");

beforeEach(() => {
  accepts = true;
  state = { projects: { alpha: {}, bravo: { archivedAt: "2026-01-01T00:00:00Z" }, charlie: {} }, tasks: [] } as unknown as ApiState;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(render);
});
afterEach(() => { act(() => { root.unmount(); }); document.body.replaceChildren(); });

test.each([["charlie", "Arşivle"], ["bravo", "Geri al"], ["charlie", "Kaldır"]])("%s → %s: the selected row takes the focus", async (name, label) => {
  const before = menuButton(name);
  await choose(name, label);
  expect(menuButton(name)).not.toBe(before);
  expect(selectedRow()?.textContent).toContain("alpha");
  expect(document.activeElement).toBe(selectedRow());
});

test("a refused request leaves the focus on the row's own button", async () => {
  accepts = false;
  await choose("charlie", "Arşivle");
  expect(document.activeElement).toBe(menuButton("charlie"));
});
