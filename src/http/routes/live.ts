import { Hono } from "hono";
import type { Env } from "../body.js";

export const liveRoutes = new Hono<Env>();
