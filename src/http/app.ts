import { Hono } from "hono";
import { HttpError, json, text, type Env } from "./body.js";
import { ALLOWED_HOSTS } from "./runtime.js";
import { systemRoutes } from "./routes/system.js";
import { tasksRoutes } from "./routes/tasks.js";
import { teamsRoutes } from "./routes/teams.js";
import { skillsRoutes } from "./routes/skills.js";
import { projectsRoutes } from "./routes/projects.js";
import { cardsRoutes } from "./routes/cards.js";
import { liveRoutes } from "./routes/live.js";
import { enginesRoutes } from "./routes/engines.js";
import { usageRoutes } from "./routes/usage.js";
import { notFound, webRoutes } from "./routes/web.js";

/** Security headers every dashboard response carries: no MIME sniffing, and no other site may frame the panel (clickjacking). */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
};

/** Builds the dashboard Hono app with Host/POST guards, API/web routes, and HTML 404 fallback. */
export function createApp(): Hono<Env> {
  const app = new Hono<Env>();

  // Post-response security and cache headers on every Hono-generated response.
  // Runs after next(), so the request-guard order below stays Host -> POST Origin -> Content-Type.
  app.use("*", async (c, next) => {
    await next();
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(k, v);
    if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
  });

  // (1) Host guard: every request, every method (DNS-rebinding / CSRF protection).
  app.use("*", async (c, next) => {
    if (!ALLOWED_HOSTS.has(c.req.header("host") ?? "")) return text(c, 403, "bad host");
    await next();
  });

  // (1b) Fetch-metadata guard: browsers mark requests from other sites (an <img> or form on any page, or the preview server on
  // PORT+1, which is "same-site") so they cannot trigger side-effecting GETs such as /api/stt?warm=1. Clients that send no
  // Sec-Fetch-Site header (curl, scripts, tests) are unaffected; "none" is the user typing the address.
  app.use("/api/*", async (c, next) => {
    const site = c.req.header("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return text(c, 403, "cross-site request");
    await next();
  });

  // (2) POST guard: Origin check, then application/json (except raw audio and pagehide beacon).
  app.use("*", async (c, next) => {
    if (c.req.method === "POST") {
      const origin = c.req.header("origin");
      if (origin) {
        let host: string;
        try { host = new URL(origin).host; } catch { return text(c, 403, "bad origin"); }
        if (!ALLOWED_HOSTS.has(host)) return text(c, 403, "bad origin");
      }
      if (c.req.path !== "/api/transcribe" && c.req.path !== "/api/viewer/bye") {
        if (!(c.req.header("content-type") ?? "").startsWith("application/json")) {
          return text(c, 415, "json only");
        }
      }
    }
    await next();
  });

  app.route("/", systemRoutes);
  app.route("/", tasksRoutes);
  app.route("/", teamsRoutes);
  app.route("/", skillsRoutes);
  app.route("/", projectsRoutes);
  app.route("/", cardsRoutes);
  app.route("/", liveRoutes);
  app.route("/", enginesRoutes);
  app.route("/", usageRoutes);
  app.route("/", webRoutes);

  app.all("*", notFound);

  app.onError((err, c) => {
    if (err instanceof HttpError) return json(c, err.status, { error: err.message });
    console.error(`${c.req.method} ${c.req.path} failed:`, err instanceof Error ? err.stack ?? err.message : String(err));
    return json(c, 500, { error: "Sunucu hatası (ayrıntı sunucu günlüğünde)." });
  });

  return app;
}
