import { Hono } from "hono";
import type { AppEnv } from "../middleware/auth";

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get("/health", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true });
});
