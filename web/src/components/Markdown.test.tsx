import { expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "./Markdown";

const html = (t: string) => renderToStaticMarkup(<Markdown text={t} />);

test("renders headings, lists, code and GFM tables", () => {
  const h = html("# Baş\n\n- a\n- b\n\n`kod`\n\n| x | y |\n|---|---|\n| 1 | 2 |");
  expect(h).toContain('<div class="md">');
  expect(h).toContain("<h1>Baş</h1>");
  expect(h).toContain("<li>a</li>");
  expect(h).toContain("<code>kod</code>");
  expect(h).toContain("<table>");
  expect(h).toContain("<td>1</td>");
});
test("shows raw HTML from agents as text, never as elements", () => {
  const h = html('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">');
  expect(h).not.toContain("<script");
  expect(h).not.toContain("<img");
  expect(h).toContain("&lt;script&gt;");
});
test("drops images but keeps their alt text", () => {
  const h = html("![logo](http://evil.example/t.png)");
  expect(h).not.toContain("<img");
  expect(h).not.toContain("evil.example");
  expect(h).toContain("logo");
});
test("links open outside the app window", () => {
  const h = html("[doc](https://example.com)");
  expect(h).toContain('href="https://example.com"');
  expect(h).toContain('target="_blank"');
  expect(h).toContain('rel="noopener noreferrer"');
  expect(h).toContain(">doc</a>");
  expect(html("[x](javascript:alert(1))")).not.toContain("javascript:");
});
test("only absolute links get target=_blank; hash links stay in the page", () => {
  const abs = html("[site](http://example.com)");
  expect(abs).toContain('target="_blank"');
  expect(abs).toContain('rel="noopener noreferrer"');
  const hash = html("[note](#user-content-fn-1)");
  expect(hash).toContain('href="#user-content-fn-1"');
  expect(hash).not.toContain("target=");
  expect(hash).not.toContain("rel=");
});
