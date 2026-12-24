import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CardProgress } from "../../lib/progress";
import { Elapsed, LiveProgress } from "./LiveProgress";

const base: CardProgress = { phase: "run", label: "Çalışıyor", startedAt: "2026-01-01T10:00:00Z", line: "" };
const html = (p: Partial<CardProgress>) => renderToStaticMarkup(<LiveProgress progress={{ ...base, ...p }} />);

test("renders nothing until there is something to show", () => {
  expect(html({})).toBe("");
});
test("shows the last line, changed files and silence, and no bar", () => {
  const h = html({ line: "son <satır>", files: { count: 300, add: 5, del: 1, more: true }, quietMin: 4 });
  expect(h).toContain("son &lt;satır&gt;");
  expect(h).toContain("300+ dosya");
  expect(h).toContain("+5");
  expect(h).toContain("−1");
  expect(h).toContain("4 dk&#x27;dır çıktı yok");
  expect(h).not.toContain("progressbar");
});
test("shows a bar of finished steps while checks run", () => {
  const h = html({ phase: "check", check: { step: 2, total: 4 } });
  expect(h).toContain('role="progressbar"');
  expect(h).toContain('aria-valuenow="1"');
  expect(h).toContain("width:25%");
});
test("shows the time since the start", () => {
  expect(renderToStaticMarkup(<Elapsed since={new Date(Date.now() - 252_500).toISOString()} />)).toContain(">4:12<");
});
