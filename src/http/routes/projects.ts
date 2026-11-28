import { Hono } from "hono";
import type { Env } from "../body.js";

export const projectsRoutes = new Hono<Env>();
