import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LocksBox } from "./LocksBox";

const lock = (owner: string, reason = "") => ({ owner, reason, acquiredAt: "2026-01-01T00:00:00Z", expiresAt: 0 });

test("renders nothing without locks", () => {
  expect(renderToStaticMarkup(<LocksBox locks={undefined} />)).toBe("");
  expect(renderToStaticMarkup(<LocksBox locks={{}} />)).toBe("");
});
test("lists each lock with path, owner and reason hint", () => {
  const h = renderToStaticMarkup(<LocksBox locks={{ "src/a.ts": lock("worker-1", "refactor"), "src/b.ts": lock("worker-2") }} />);
  expect(h).toContain("Aktif dosya kilitleri");
  expect(h).toContain("2 kilit");
  expect(h).toContain("src/a.ts");
  expect(h).toContain("worker-2");
  expect(h).toContain('title="refactor"');
  expect(h).toContain("/assets/lock-file.svg");
});
