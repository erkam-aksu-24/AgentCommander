import { expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { UsageReport } from "../../../../src/usage";
import type { ApiState } from "../../api/types";

vi.mock("../../api/AppState", () => ({ useApp: () => ({ act: () => Promise.resolve(true), state: null }) }));
const { BudgetTable } = await import("./BudgetBox");

const bucket = (tokens: number, costUsd = 0, noData = 0) => ({ runs: 1, ok: 1, errors: 0, stopped: 0, running: 0, durationMs: 0, quotaHits: 0, tokens, costUsd, noData });
const state = {
  projects: { shop: { name: "shop", path: "/shop", git: true, budget: { usd: 2 } } }, settings: {},
  budgets: [{ project: "shop", spent: { usd: 2.4, tokens: 9 }, limit: { usd: 2 }, over: true }]
} as unknown as ApiState;
const report = (days: number) => ({ days, projects: [{ project: "shop", today: bucket(1500, 2.4), period: bucket(3000, 4.8, 1) }, { project: null, today: bucket(0), period: bucket(10) }] }) as unknown as UsageReport;
const html = (days: number) => renderToStaticMarkup(<BudgetTable state={state} report={report(days)} onSaved={() => undefined} />);

test("shows use and budget per project and marks a used-up one", () => {
  const h = html(7);
  expect(h).toContain("Tüm projeler");
  expect(h).toContain("1.500 token");
  expect(h).toContain("≥ 3.000 token");
  expect(h).toContain('value="2"');
  expect(h.match(/Doldu/g)).toHaveLength(1);
});
test("runs without a project have no budget fields, and one day needs one column", () => {
  expect(html(7).match(/<input/g)).toHaveLength(4); // all + shop, two limits each
  expect(html(1)).not.toContain("3.000");
});
