import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiState, Task } from "../../api/types";

const tasks = [
  { id: 1, title: "Self", status: "todo", project: "a", dependsOn: [3] },
  { id: 2, title: "Offered", status: "todo", project: "a" },
  { id: 3, title: "In the archive", status: "todo", project: "old" },
  { id: 4, title: "Not offered", status: "todo", project: "old" },
] as unknown as Task[];
const state = { projects: { a: {}, old: { archivedAt: "2026-01-01T00:00:00Z" } }, tasks } as unknown as ApiState;
vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve({}), state }) }));
vi.mock("../../components/Toast", () => ({ useToast: () => () => undefined }));
const { TaskDeps } = await import("./TaskDeps");

test("offers no archived task, but still names one the task already waits for", () => {
  const h = renderToStaticMarkup(<TaskDeps task={tasks[0]!} />);
  expect([...h.matchAll(/<option value="#(\d+)/g)].map(m => m[1])).toEqual(["2"]);
  expect(h).toContain("#3 In the archive");
});
