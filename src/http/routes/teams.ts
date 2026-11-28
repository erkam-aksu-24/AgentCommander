import { Hono } from "hono";
import type { Env } from "../body.js";

export const teamsRoutes = new Hono<Env>();
