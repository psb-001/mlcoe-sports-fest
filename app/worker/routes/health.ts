import { Hono } from "hono";
import type { AppEnv } from "../middleware/auth";

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get("/health", (c) => c.json({ ok: true }));
