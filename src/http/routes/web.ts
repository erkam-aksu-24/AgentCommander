import { Hono } from "hono";
import type { Env } from "../body.js";

export const webRoutes = new Hono<Env>();
