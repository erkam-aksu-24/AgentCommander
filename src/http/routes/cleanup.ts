/** Leftover task branches and folders (cleanup.ts): the list and removing what the user picked. */
import { Hono } from "hono";
import * as z from "zod/v4";
import { bad, f, json, readJson, type Env } from "../body.js";
import { CLEANUP_MAX_ITEMS, listLeftovers } from "../../cleanup.js";
import { cleanUp, isRunning } from "../../dispatcher.js";
import { t } from "../../i18n/index.js";

const CleanupBody = z.object({
  mode: f.text(10),
  items: f.any()
});

const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length > 0 && x.length <= max;
type Pick = { project: string; branch: string; head: string };
const isPick = (x: unknown): x is Pick => {
  const p = (x ?? {}) as Record<string, unknown>;
  return text(p.project, 60) && text(p.branch, 300) && p.branch.startsWith("collab/") && text(p.head, 64);
};

export const cleanupRoutes = new Hono<Env>();

cleanupRoutes.get("/api/cleanup", async c => json(c, 200, { items: await listLeftovers(isRunning) }));

cleanupRoutes.post("/api/cleanup", async c => {
  const b = await readJson(c, CleanupBody);
  const items: unknown[] = Array.isArray(b.items) ? b.items : [];
  if ((b.mode !== "folder" && b.mode !== "branch") || !items.length || items.length > CLEANUP_MAX_ITEMS || !items.every(isPick)) return bad(c, t("cleanup.invalid"));
  const r = await cleanUp(items.map(({ project, branch, head }) => ({ project, branch, head })), b.mode);
  return r === "busy" ? json(c, 409, { error: t("cleanup.busy") }) : json(c, 200, { ok: true, ...r });
});
