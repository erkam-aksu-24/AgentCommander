import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiState, Run } from "../api/types";

let state: ApiState;
vi.mock("../api/AppState", () => ({ useApp: () => ({ state }) }));
vi.mock("../api/useEngines", () => ({ useEngines: () => ({ engines: [] }) }));
const { AgentList, AgentsMenu } = await import("./AgentsMenu");

const run = (id: number, kind: string) => ({ id, kind, status: "running", taskId: id, agent: "a" + id, model: "m" }) as unknown as Run;
const use = (runs: Run[]) => {
  state = { runs, running: runs.map(r => r.id), settings: { manager: { engine: "claude", model: "opus" } } } as unknown as ApiState;
};

test("the button names the manager and counts running workers; the box starts closed", () => {
  use([run(1, "worker"), run(2, "worker")]);
  const h = renderToStaticMarkup(<AgentsMenu />);
  expect(h).toContain("Üst ajan");
  expect(h).toContain("2 işçi çalışıyor");
  expect(h).toContain('aria-expanded="false"');
  expect(h).not.toContain("agcard");
});

test("no count without workers, and the dot shows whether the manager is busy", () => {
  use([]);
  const idle = renderToStaticMarkup(<AgentsMenu />);
  expect(idle).not.toContain("işçi çalışıyor");
  expect(idle).not.toContain('class="tc');
  expect(idle).toContain("dot g");
  use([run(1, "plan")]);
  expect(renderToStaticMarkup(<AgentsMenu />)).toContain("dot a");
});

test("the list has the manager, the memory agent and one card per worker", () => {
  use([run(1, "memory"), run(2, "worker"), run(3, "worker")]);
  const h = renderToStaticMarkup(<AgentList />);
  for (const text of ["Üst ajan", "Hafıza ajanı", "İşçi-1", "İşçi-2"]) expect(h).toContain(text);
  expect(h.match(/class="agcard"/g)).toHaveLength(4);
});
