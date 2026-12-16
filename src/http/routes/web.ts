import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { text, type Env } from "../body.js";
import { resolveWebFile } from "../../webstatic.js";
import { injectToken, isNavigation } from "../apitoken.js";
import { locale, t } from "../../i18n/index.js";

const ROUTES_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSET_DIR = path.resolve(ROUTES_DIR, "../../../public/assets");
const WEB_DIR = path.resolve(ROUTES_DIR, "../../web");
const ASSET_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png" };

/** The page for an unknown address: same look as the panel, with a way back. */
const notFoundPage = () => `<!DOCTYPE html><html lang="${locale()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t("http.notFoundPage.title")}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d12;color:#e6edf3;font:400 15px/1.5 system-ui,sans-serif}main{text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px;font-weight:600}p{margin:6px 0;color:#9aa4b2}a{color:#a5b4fc}</style></head><body><main><h1>${t("http.notFoundPage.heading")}</h1><p>${t("http.notFoundPage.body")}</p><p><a href="/">${t("http.notFoundPage.back")}</a></p></main></body></html>`;

export const notFound = (c: Context) => text(c, 404, notFoundPage(), "text/html; charset=utf-8");

export const webRoutes = new Hono<Env>();

// Old preview address: keep bookmarks working (the #fragment survives the redirect).
const redirectRoot = (c: Context) =>
  c.newResponse(null, 302, { Location: "/", "Cache-Control": "no-store" });

webRoutes.get("/yeni", redirectRoot);
webRoutes.get("/yeni/*", redirectRoot);

async function serveWeb(c: Context): Promise<Response> {
  const pathname = new URL(c.req.url).pathname;
  if (pathname !== "/" && !pathname.startsWith("/app/")) return notFound(c);
  const rel = pathname === "/" ? "" : pathname.slice(1);
  const f = resolveWebFile(WEB_DIR, rel);
  if (!f) return text(c, 404, "not found");
  try {
    const buf = await fs.readFile(f.file);
    // The app shell carries the API token, but only for a browser's top-level page load (see apitoken.ts).
    if (rel === "" && isNavigation(n => c.req.header(n))) {
      return c.newResponse(injectToken(buf.toString("utf8")), 200, { "Content-Type": f.type, "Cache-Control": f.cache });
    }
    return c.newResponse(new Uint8Array(buf), 200, { "Content-Type": f.type, "Cache-Control": f.cache });
  } catch {
    return text(c, 404, path.basename(f.file) === "index.html" ? t("http.uiNotBuilt") : "not found");
  }
}

webRoutes.get("/", serveWeb);
webRoutes.get("/app/*", serveWeb);

webRoutes.get("/assets/*", async c => {
  const pathname = new URL(c.req.url).pathname;
  if (!pathname.startsWith("/assets/")) return notFound(c);
  const file = pathname.slice("/assets/".length);
  const type = ASSET_TYPES[path.extname(file)];
  if (!/^[\w-]+\.(svg|png)$/.test(file) || !type) return text(c, 404, "not found");
  try {
    const buf = await fs.readFile(path.join(ASSET_DIR, file));
    return c.newResponse(new Uint8Array(buf), 200, { "Content-Type": type, "Cache-Control": "public, max-age=3600" });
  } catch {
    return text(c, 404, "not found");
  }
});
