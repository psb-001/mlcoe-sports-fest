import { zValidator } from "@hono/zod-validator";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import type * as z from "zod";
import { createAuth } from "../auth";
import { type AppDb, type StudentRow, createDb, students } from "../db";
import {
  type Env,
  fail,
  isUniqueViolation,
  normalizeEmail,
  normalizeIdentifier,
  normalizePrn,
} from "../lib";
import { timingSafeStringEqual } from "../password";

export interface AuthSessionInfo {
  userId: string;
  sessionId: string | null;
  sessionToken: string | null;
  username: string;
  email: string | null;
  role: string;
}

export interface AppVariables {
  db: AppDb;
  authSession: AuthSessionInfo;
  student: StudentRow;
  requestId: string;
}

export interface AppEnv {
  Bindings: Env;
  Variables: AppVariables;
}

export type UserRateLimiterKey = "PWD_CHANGE_LIMITER" | "WRITE_LIMITER";

/** Attach Drizzle D1 client to Hono context for all API handlers. */
export const attachDb: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("db", createDb(c.env.DB));
  await next();
};

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

/** Resolve (and on first login, atomically link/claim) the seeded D1 student row for a Better Auth session. */
async function resolveStudent(db: AppDb, authSession: AuthSessionInfo): Promise<StudentRow | null> {
  const byAuthId = await db
    .select()
    .from(students)
    .where(eq(students.authUserId, authSession.userId))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  if (byAuthId) {
    if (byAuthId.claimedAt === null) {
      const now = Date.now();
      const claimed = await db
        .update(students)
        .set({ claimedAt: now, updatedAt: now })
        .where(and(eq(students.id, byAuthId.id), isNull(students.claimedAt)))
        .returning()
        .then((rows) => rows[0] ?? null);
      if (claimed) return claimed;
      return (
        (await db
          .select()
          .from(students)
          .where(eq(students.id, byAuthId.id))
          .limit(1)
          .then((rows) => rows[0] ?? null)) ?? { ...byAuthId, claimedAt: now, updatedAt: now }
      );
    }
    return byAuthId;
  }

  let matched: StudentRow | null = null;
  const rawUsername = authSession.username.trim();
  if (rawUsername) {
    const ident = normalizeIdentifier(rawUsername);
    const lower = rawUsername.toLowerCase();
    const prn = normalizePrn(rawUsername);
    matched = await db
      .select()
      .from(students)
      .where(
        or(
          eq(students.username, ident),
          sql`LOWER(${students.username}) = ${lower}`,
          eq(students.prn, prn),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null);
  }

  if (!matched && authSession.email && !authSession.email.endsWith("@students.mlcoe.local")) {
    const email = normalizeEmail(authSession.email);
    matched = await db
      .select()
      .from(students)
      .where(eq(students.email, email))
      .limit(1)
      .then((rows) => rows[0] ?? null);
  }

  if (!matched) return null;

  if (matched.authUserId && matched.authUserId !== authSession.userId) {
    fail(409, "This account is already linked to another login. Contact the organisers desk.");
  }

  const now = Date.now();
  try {
    const linked = await db
      .update(students)
      .set({
        authUserId: authSession.userId,
        claimedAt: matched.claimedAt ?? now,
        updatedAt: now,
      })
      .where(and(eq(students.id, matched.id), isNull(students.authUserId)))
      .returning()
      .then((rows) => rows[0] ?? null);
    if (linked) return linked;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }

  // Parallel first-login request won the link race — re-query by authUserId cleanly.
  const linkedByAuth = await db
    .select()
    .from(students)
    .where(eq(students.authUserId, authSession.userId))
    .limit(1)
    .then((rows) => rows[0] ?? null);
  if (linkedByAuth) return linkedByAuth;

  fail(409, "This account is already linked to another login. Contact the organisers desk.");
}

/**
 * Require a verified Better Auth session linked to a seeded D1 student row.
 * When `passwordChanged` is true, blocks accounts with `must_change_password === 1`
 * with HTTP 403 until they rotate their temporary password via `/api/me/change-password`.
 */
export function requireAuth(opts?: { passwordChanged?: boolean }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const db = c.get("db");
    const env = c.env;

    let authSession: AuthSessionInfo | null = null;

    // Optional local-dev bypass: strictly impossible in production; requires
    // ENVIRONMENT === "development", explicit ALLOW_DEV_AUTH === "true", AND localhost/127.0.0.1.
    const devBypassEnabled =
      env.ENVIRONMENT === "development" &&
      env.ALLOW_DEV_AUTH === "true" &&
      isLocalhostUrl(c.req.url);
    if (devBypassEnabled) {
      const devUsername = c.req.header("x-dev-username")?.trim();
      if (devUsername) {
        authSession = {
          userId: `dev_${normalizeIdentifier(devUsername)}`,
          sessionId: null,
          sessionToken: null,
          username: devUsername,
          email: devUsername.includes("@") ? normalizeEmail(devUsername) : null,
          role: "student",
        };
      }
    }

    if (!authSession) {
      const auth = createAuth(env, c.req.url, db);
      const sessionResult = await auth.api.getSession({
        headers: c.req.raw.headers,
      });
      if (!sessionResult?.user || !sessionResult?.session) {
        fail(401, "Not signed in");
      }
      const authUser = sessionResult.user as typeof sessionResult.user & {
        username?: string | null;
        role?: string | null;
      };
      authSession = {
        userId: authUser.id,
        sessionId: sessionResult.session.id,
        sessionToken: sessionResult.session.token,
        username: authUser.username ?? "",
        email: authUser.email ?? null,
        role: authUser.role ?? "student",
      };
    }

    const student = await resolveStudent(db, authSession);
    if (!student) {
      fail(
        404,
        !authSession.username
          ? "This login is not linked to a registered student yet. Contact the organisers desk."
          : authSession.username.includes("@")
            ? "This email is not registered for the fest. Contact the organisers desk."
            : "This PRN is not registered for the fest. Contact the organisers desk.",
      );
    }

    if (opts?.passwordChanged && student.mustChangePassword === 1) {
      fail(403, "Change your temporary password first");
    }

    c.set("authSession", authSession);
    c.set("student", student);
    await next();
  };
}

/** Require an authenticated admin (must follow `requireAuth`). */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const student = c.get("student");
  if (student.role !== "admin") {
    fail(403, "Admins only");
  }
  await next();
};

/** Constant-time check for `x-seed-token` against `env.SEED_TOKEN`. */
export const requireSeedToken: MiddlewareHandler<AppEnv> = async (c, next) => {
  const expected = c.env.SEED_TOKEN;
  const provided = c.req.header("x-seed-token") ?? "";
  if (!expected || !provided || !timingSafeStringEqual(provided, expected)) {
    fail(401, "Invalid seed token");
  }
  await next();
};

/** Per-student Cloudflare Workers native rate limiter middleware (must follow `requireAuth`). */
export function rateLimitByUser(limiterKey: UserRateLimiterKey): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limiter = c.env[limiterKey];
    if (limiter) {
      const student = c.get("student");
      try {
        const { success } = await limiter.limit({ key: `${limiterKey}:${student.id}` });
        if (!success) {
          c.header("Retry-After", "60");
          return c.json({ error: "Too many requests. Please wait a moment and try again." }, 429);
        }
      } catch (err) {
        console.warn(`[rate-limit] ${limiterKey} error:`, err);
      }
    }
    await next();
  };
}

/**
 * Zod v4 JSON body validator wired through `@hono/zod-validator` that formats
 * every validation failure cleanly as `400 { error: "..." }`.
 */
export function validateJson<T extends z.ZodType>(schema: T) {
  return zValidator("json", schema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const message = firstIssue?.message || "Invalid request payload";
      return c.json({ error: message }, 400);
    }
  });
}

/** Zod v4 query-string validator returning `400 { error: "..." }` on failure. */
export function validateQuery<T extends z.ZodType>(schema: T) {
  return zValidator("query", schema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const message = firstIssue?.message || "Invalid query parameters";
      return c.json({ error: message }, 400);
    }
  });
}

/** Zod v4 route-param validator returning `400 { error: "..." }` on failure. */
export function validateParam<T extends z.ZodType>(schema: T) {
  return zValidator("param", schema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      const message = firstIssue?.message || "Invalid route parameter";
      return c.json({ error: message }, 400);
    }
  });
}
