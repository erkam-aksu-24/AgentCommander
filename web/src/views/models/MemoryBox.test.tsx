import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Settings } from "../../api/types";

let settings: Partial<Settings> = {};
vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve({}), state: { settings } }) }));
vi.mock("../../components/Toast", () => ({ useToast: () => () => undefined }));
const engine = { id: "claude", label: "Claude Code", state: "ready", canManage: true, efforts: [], models: [{ id: "haiku", name: "Haiku" }] };
vi.mock("../../api/useEngines", () => ({ useEngines: () => ({ engines: [engine, { ...engine, id: "other", label: "Other", canManage: false }] }) }));
const { MemoryBox } = await import("./MemoryBox");

test("without an agent: defaults, fixed rules and only engines that can manage", () => {
  settings = {};
  const h = renderToStaticMarkup(<MemoryBox />);
  expect(h).toContain("Ajan yok: sabit kurallar");
  expect(h).toContain("Claude Code");
  expect(h).not.toContain("Other");
  expect(h).toContain("olduğu gibi saklanır");
  expect(h).not.toContain('type="number"');
  expect(h).not.toContain("set-picker");
});

test("with an agent: model picker and quota hint", () => {
  settings = { memory: { enabled: false, everyMessages: 5, idleMinutes: 2, minIntervalMinutes: 0, agent: { engine: "claude", model: "haiku" } } };
  const h = renderToStaticMarkup(<MemoryBox />);
  expect(h).toContain("set-picker");
  expect(h).toContain("Claude Code kullanım hakkınızdan");
  expect(h.match(/type="number"[^>]*value="\d+"/g)?.map(x => x.match(/value="(\d+)"/)![1])).toEqual(["5", "2", "0"]);
  expect(h).not.toContain('checked=""');
});
