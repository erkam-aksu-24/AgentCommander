import { Hono } from "hono";
import { HttpError, json, text, type Env } from "./body.js";
import { ALLOWED_HOSTS } from "./runtime.js";
import { systemRoutes } from "./routes/system.js";
import { tasksRoutes } from "./routes/tasks.js";
import { teamsRoutes } from "./routes/teams.js";
import { skillsRoutes } from "./routes/skills.js";
import { profilesRoutes } from "./routes/profiles.js";
import { projectsRoutes } from "./routes/projects.js";
import { liveRoutes } from "./routes/live.js";
import { enginesRoutes } from "./routes/engines.js";
import { usageRoutes } from "./routes/usage.js";
import { notFound, webRoutes } from "./routes/web.js";

/** Builds the dashboard Hono app with Host/POST guards, API/web routes, and HTML 404 fallback. */
export function createApp(): Hono<Env> {
  const app = new Hono<Env>();

  // Post-response security and cache headers on every Hono-generated response.
  // Runs after next(), so the request-guard order below stays Host -> POST Origin -> Content-Type.
  app.use("*", async (c, next) => {
    await next();
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
  });

  // (1) Host guard: every request, every method (DNS-rebinding / CSRF protection).
  app.use("*", async (c, next) => {
    if (!ALLOWED_HOSTS.has(c.req.header("host") ?? "")) return text(c, 403, "bad host");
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
  app.route("/", profilesRoutes);
  app.route("/", projectsRoutes);
  app.route("/", liveRoutes);
  app.route("/", enginesRoutes);
  app.route("/", usageRoutes);
  app.route("/", webRoutes);

  app.all("*", notFound);

  app.onError((err, c) =>
    json(c, err instanceof HttpError ? err.status : 500, { error: err.message })
  );

  return app;
}
