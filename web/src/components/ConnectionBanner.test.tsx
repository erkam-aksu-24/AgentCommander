import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectionNotice } from "./ConnectionBanner";

test("shows the offline text only when disconnected", () => {
  const off = renderToStaticMarkup(<ConnectionNotice connected={false} />);
  expect(off).toContain("Sunucuya bağlanılamıyor");
  expect(off).toContain('role="status"');
  expect(renderToStaticMarkup(<ConnectionNotice connected />)).not.toContain("Sunucuya");
});
