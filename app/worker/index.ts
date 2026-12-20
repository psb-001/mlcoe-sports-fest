// Cloudflare Worker API — Hono + Zod v4 + Drizzle ORM (D1) + Better Auth 1.7.31.
// Live scores remain in Convex (see convex/fixtures.ts); this Worker serves
// /api/auth/* (Better Auth), /api/* (student/team/admin API), and falls back
// to static SPA assets for everything else.

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createAuth } from "./auth";
import { HttpError } from "./lib";
import { type AppEnv, attachDb } from "./middleware/auth";
import { adminRoutes } from "./routes/admin";
import { formatsRoutes } from "./routes/formats";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";
import { teamsRoutes } from "./routes/teams";

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.message }, err.status as ContentfulStatusCode);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: err.message || "Bad request" }, err.status);
  }
  console.error("API error", err);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});

// Mount Better Auth directly before custom API middlewares.
app.on(["POST", "GET"], "/api/auth/*", (c) => {
  return createAuth(c.env, c.req.url).handler(c.req.raw);
});

// Attach Drizzle D1 client for all application API routes.
app.use("/api/*", attachDb);

app.route("/api", healthRoutes);
app.route("/api", formatsRoutes);
app.route("/api", meRoutes);
app.route("/api", teamsRoutes);
app.route("/api", adminRoutes);

// Unmatched API endpoints return JSON 404 (never HTML SPA fallback).
app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

// Everything else falls back to static SPA assets when bound.
app.all("*", async (c) => {
  if (c.env.ASSETS) {
    return await c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: "Not found" }, 404);
});

export default app;
