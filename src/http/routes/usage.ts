import { Hono } from "hono";
import { json, type Env } from "../body.js";
import { listEngines } from "../../engines/index.js";
import { read } from "../../db/tx.js";
import { computeUsage } from "../../usage.js";

export const usageRoutes = new Hono<Env>();

/** Per-engine run counts, run time, errors and quota warnings for today and the last `days` days (default 7, at most 90). */
usageRoutes.get("/api/usage", async c => {
  const days = Number(c.req.query("days") ?? 7);
  const { runs, limits } = await read(st => ({ runs: st.runs.list(), limits: st.settings.get().usageLimits ?? {} }));
  return json(c, 200, computeUsage(runs, { days: Number.isFinite(days) ? days : 7, engines: listEngines().map(e => e.id), limits }));
});
