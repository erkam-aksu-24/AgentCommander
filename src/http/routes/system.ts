import { Hono } from "hono";
import type { Env } from "../body.js";

export const systemRoutes = new Hono<Env>();
