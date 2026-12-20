// Cloudflare Worker API — Hono + Zod v4 + Drizzle ORM (D1) + Better Auth 1.7.31.
// Live scores remain in Convex (see convex/fixtures.ts); this Worker serves
// /api/auth/* (Better Auth), /api/* (student/team/admin API), scheduled D1 session
// cleanup, and falls back to static SPA assets for everything else.

import { lt } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { createAuth, parseTrustedOriginsEnv, resolveOrigin } from "./auth";
import { createDb, session, verification } from "./db";
import {
  type Env,
  isD1BusyError,
  isForeignKeyViolation,
  isUniqueViolation,
  normalizeIdentifier,
} from "./lib";
import { type AppEnv, attachDb } from "./middleware/auth";
import { adminRoutes } from "./routes/admin";
import { formatsRoutes } from "./routes/formats";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";
import { teamsRoutes } from "./routes/teams";

const STATE_CHANGING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function setResponseHeaderSafe(res: Response, name: string, value: string): Response {
  try {
    res.headers.set(name, value);
    return res;
  } catch {
    const headers = new Headers(res.headers);
    headers.set(name, value);
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
}

function isAllowedOrigin(originHeader: string, env: Env, requestUrl: string): boolean {
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  const normalized = parsedOrigin.origin;

  const requestOrigin = resolveOrigin(requestUrl);
  if (requestOrigin && normalized === requestOrigin) return true;

  const configuredBaseOrigin = resolveOrigin(env.BETTER_AUTH_URL?.trim());
  if (configuredBaseOrigin && normalized === configuredBaseOrigin) return true;

  for (const trusted of parseTrustedOriginsEnv(env.TRUSTED_ORIGINS)) {
    if (trusted === normalized) return true;
  }

  if (env.ENVIRONMENT === "development") {
    const host = parsedOrigin.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.")
    ) {
      return true;
    }
  }

  return false;
}

function resolveHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  const reqId = c.get("requestId");
  if (err instanceof HTTPException) {
    if (err.status >= 500) {
      console.error("API 5xx HTTPException", {
        requestId: reqId,
        status: err.status,
        message: err.message,
        err,
      });
      return c.json({ error: "Internal server error" }, err.status);
    }
    return c.json({ error: err.message || "Bad request" }, err.status);
  }
  if (isUniqueViolation(err)) {
    return c.json({ error: "This record already exists." }, 409);
  }
  if (isForeignKeyViolation(err)) {
    return c.json({ error: "Referenced record no longer exists." }, 404);
  }
  if (isD1BusyError(err)) {
    c.header("Retry-After", "2");
    return c.json({ error: "Server is busy. Please retry in a moment." }, 503);
  }
  console.error("API error", { requestId: reqId, err });
  return c.json({ error: "Internal server error" }, 500);
});

// 1. Official Hono observability & security middlewares for all API routes.
app.use("/api/*", requestId());
app.use("/api/*", secureHeaders());

// 2. Default private no-store caching across /api/*, with explicit public cache on JWKS
//    (and /api/sports/formats overrides via its own Cache-Control + ETag + Edge Cache).
app.use("/api/*", async (c, next) => {
  await next();
  if (c.req.path === "/api/auth/jwks" && c.req.method === "GET" && c.res.status === 200) {
    c.res = setResponseHeaderSafe(c.res, "Cache-Control", "public, max-age=60, s-maxage=300");
    return;
  }
  if (!c.res.headers.has("Cache-Control")) {
    c.res = setResponseHeaderSafe(c.res, "Cache-Control", "private, no-store");
  }
});

// 3. Origin/CSRF protection on state-changing /api/* requests when `Origin` header is present
//    (CLI seed/provision scripts using `x-seed-token` without `Origin` pass cleanly).
app.use("/api/*", async (c, next) => {
  if (STATE_CHANGING_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin !== undefined && !isAllowedOrigin(origin, c.env, c.req.url)) {
      return c.json({ error: "Cross-origin request blocked." }, 403);
    }
  }
  await next();
});

// 4. Official Hono body-limit middleware: 512 KB for bulk admin seed/provision, 32 KB everywhere else.
const standardBodyLimit = bodyLimit({
  maxSize: 32 * 1024,
  onError: (c) => c.json({ error: "Payload too large" }, 413),
});
const bulkAdminBodyLimit = bodyLimit({
  maxSize: 512 * 1024,
  onError: (c) => c.json({ error: "Payload too large" }, 413),
});
app.use("/api/*", (c, next) => {
  if (c.req.path === "/api/admin/seed" || c.req.path === "/api/admin/provision-existing") {
    return bulkAdminBodyLimit(c, next);
  }
  return standardBodyLimit(c, next);
});

// 5. Attach a single Drizzle D1 client per request (shared by Better Auth + all API routes).
app.use("/api/*", attachDb);

// 6. Workers native rate limits for sign-in: generous NAT IP ceiling + per-account bucket
//    keyed on normalized username/PRN or email so 600 classmates on campus Wi-Fi never collide.
app.post("/api/auth/sign-in/*", async (c, next) => {
  const clientIp =
    c.req.header("cf-connecting-ip")?.trim() ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "";
  const isDev = c.env.ENVIRONMENT === "development";
  const reqHost = resolveHostname(c.req.url);
  const isLoopback =
    !clientIp ||
    clientIp === "127.0.0.1" ||
    clientIp === "::1" ||
    clientIp === "::ffff:127.0.0.1" ||
    clientIp === "localhost" ||
    reqHost === "localhost" ||
    reqHost === "127.0.0.1";

  if (c.env.AUTH_IP_LIMITER && !(isDev && isLoopback)) {
    try {
      const { success } = await c.env.AUTH_IP_LIMITER.limit({
        key: `auth_ip:${clientIp || "unknown"}`,
      });
      if (!success) {
        c.header("Retry-After", "60");
        return c.json(
          { error: "Too many sign-in attempts from this network. Please wait a minute." },
          429,
        );
      }
    } catch (err) {
      console.warn("[rate-limit] AUTH_IP_LIMITER error:", err);
    }
  }

  if (c.env.AUTH_ACCOUNT_LIMITER) {
    let rawIdentifier = "";
    try {
      const cloned = (await c.req.raw.clone().json()) as Record<string, unknown> | null;
      if (cloned && typeof cloned === "object") {
        const candidate =
          typeof cloned.username === "string"
            ? cloned.username
            : typeof cloned.email === "string"
              ? cloned.email
              : "";
        rawIdentifier = candidate.trim();
      }
    } catch {
      // Non-JSON body; let Better Auth handle validation.
    }
    if (rawIdentifier) {
      try {
        const { success } = await c.env.AUTH_ACCOUNT_LIMITER.limit({
          key: `auth_acct:${normalizeIdentifier(rawIdentifier)}`,
        });
        if (!success) {
          c.header("Retry-After", "60");
          return c.json(
            { error: "Too many sign-in attempts for this account. Please wait a minute." },
            429,
          );
        }
      } catch (err) {
        console.warn("[rate-limit] AUTH_ACCOUNT_LIMITER error:", err);
      }
    }
  }

  await next();
});

// 7. Mount Better Auth reusing the request-scoped Drizzle client.
app.on(["POST", "GET"], "/api/auth/*", (c) => {
  return createAuth(c.env, c.req.url, c.get("db")).handler(c.req.raw);
});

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

/** Daily cron handler: prune expired Better Auth sessions & verification tokens via Drizzle. */
async function scheduled(
  _controller: ScheduledController,
  env: Env,
  _ctx: ExecutionContext,
): Promise<void> {
  const db = createDb(env.DB);
  const now = new Date();
  await db.batch([
    db.delete(session).where(lt(session.expiresAt, now)),
    db.delete(verification).where(lt(verification.expiresAt, now)),
  ]);
}

export default {
  fetch: app.fetch,
  scheduled,
};
