import { Hono } from "hono";
import type { Env } from "../body.js";

export const profilesRoutes = new Hono<Env>();
