import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins/jwt";
import { username } from "better-auth/plugins/username";
import { and, eq, or } from "drizzle-orm";
import { type AppDb, account, authSchema, createDb, user } from "./db";
import { type Env, fail, isUniqueViolation, newId, normalizeEmail } from "./lib";
import { hashPassword, isValidPbkdf2Hash, verifyPassword } from "./password";

const DEV_FALLBACK_SECRET = "mlcoe-dev-secret-at-least-32-chars-long";

export function resolveOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function parseTrustedOriginsEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const origin = resolveOrigin(trimmed);
    out.push(origin ?? trimmed);
  }
  return out;
}

export function createAuth(env: Env, requestUrl?: string, existingDb?: AppDb) {
  const isDev = env.ENVIRONMENT === "development";
  const isProd = env.ENVIRONMENT === "production";
  const secret = env.BETTER_AUTH_SECRET?.trim() || (isDev ? DEV_FALLBACK_SECRET : "");
  if (!secret) {
    fail(500, "Server is missing BETTER_AUTH_SECRET configuration.");
  }

  const configuredBaseOrigin = resolveOrigin(env.BETTER_AUTH_URL?.trim());
  const requestOrigin = resolveOrigin(requestUrl);
  const baseURL = (env.BETTER_AUTH_URL?.trim() || requestOrigin || "http://localhost:8787").replace(
    /\/+$/,
    "",
  );

  const trustedSet = new Set<string>();
  if (configuredBaseOrigin) trustedSet.add(configuredBaseOrigin);
  for (const extra of parseTrustedOriginsEnv(env.TRUSTED_ORIGINS)) {
    trustedSet.add(extra);
  }

  if (!isProd) {
    if (requestOrigin) {
      if (!configuredBaseOrigin && !isDev) {
        console.warn(
          "[auth] BETTER_AUTH_URL is unset in non-production preview; allowing request origin:",
          requestOrigin,
        );
      }
      trustedSet.add(requestOrigin);
    }
    if (isDev) {
      trustedSet.add("http://localhost:5173");
      trustedSet.add("http://127.0.0.1:5173");
      trustedSet.add("http://localhost:8787");
      trustedSet.add("http://127.0.0.1:8787");
      trustedSet.add("http://10.*");
      trustedSet.add("http://192.168.*");
    }
  } else if (!configuredBaseOrigin && requestOrigin) {
    console.warn(
      "[auth] BETTER_AUTH_URL is unset; falling back to request origin. Configure BETTER_AUTH_URL in production.",
      requestOrigin,
    );
    trustedSet.add(requestOrigin);
  }

  const db = existingDb ?? createDb(env.DB);

  return betterAuth({
    secret,
    baseURL,
    basePath: "/api/auth",
    trustedOrigins: Array.from(trustedSet),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: authSchema,
    }),
    // Disable Better Auth's built-in 3 req/10s per-IP rate limiter (which breaks
    // 500-600 students behind shared campus Wi-Fi NAT). Cloudflare Workers native
    // `ratelimits` enforce per-account + generous NAT IP limits in worker/index.ts.
    rateLimit: {
      enabled: false,
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      password: {
        hash: hashPassword,
        verify: verifyPassword,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          defaultValue: "student",
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // Keep cookieCache disabled so password-change & admin reset-login
      // session revocations take effect immediately against D1.
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      useSecureCookies: baseURL.startsWith("https://"),
      defaultCookieAttributes: {
        sameSite: "lax",
        httpOnly: true,
      },
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
    plugins: [
      username({
        minUsernameLength: 2,
        maxUsernameLength: 64,
        usernameValidator: (u) => /^[a-zA-Z0-9._-]+$/.test(u),
        usernameNormalization: (u) => u.trim().toLowerCase(),
        validationOrder: { username: "post-normalization" },
      }),
      jwt({
        jwks: {
          keyPairConfig: { alg: "RS256", modulusLength: 2048 },
        },
        jwt: {
          issuer: baseURL,
          audience: "convex",
          expirationTime: "15m",
          definePayload: ({ user: u }) => ({
            sub: u.id,
            role: (u as Record<string, unknown>).role ?? "student",
            username: (u as Record<string, unknown>).username ?? null,
            email: u.email,
          }),
        },
      }),
    ],
  });
}

export type AppAuth = ReturnType<typeof createAuth>;

export interface ProvisionAuthUserOptions {
  username: string;
  displayUsername?: string;
  email?: string | null;
  name: string;
  role: "student" | "admin" | "scorer";
  password?: string;
  precomputedPasswordHash?: string;
  forceResetPassword?: boolean;
}

async function resolvePasswordHash(opts: {
  password?: string;
  precomputedPasswordHash?: string;
}): Promise<string> {
  if (opts.precomputedPasswordHash && isValidPbkdf2Hash(opts.precomputedPasswordHash)) {
    return opts.precomputedPasswordHash;
  }
  if (opts.password) {
    return hashPassword(opts.password);
  }
  fail(400, "A valid password or precomputed PBKDF2 password hash is required.");
}

/**
 * Idempotently creates or updates a Better Auth `user` + credential `account`
 * directly via Drizzle + WebCrypto PBKDF2-SHA256 (or a precomputed PBKDF2 hash
 * for 0ms Worker CPU). Works even with `emailAndPassword.disableSignUp: true`
 * and guards `account` against duplicate credential rows via `idx_account_provider_account`.
 */
export async function provisionAuthUser(
  db: AppDb,
  opts: ProvisionAuthUserOptions,
): Promise<{ authUserId: string; created: boolean }> {
  const normalizedUsername = opts.username.trim().toLowerCase();
  const displayUsername = (opts.displayUsername ?? opts.username).trim();
  const email = opts.email?.trim()
    ? normalizeEmail(opts.email)
    : `${normalizedUsername}@students.mlcoe.local`;
  const nowDate = new Date();

  const findExistingUser = () =>
    db
      .select()
      .from(user)
      .where(or(eq(user.username, normalizedUsername), eq(user.email, email)))
      .limit(1)
      .then((rows) => rows[0] ?? null);

  let existing = await findExistingUser();

  if (!existing) {
    const authUserId = newId();
    const hashedPassword = await resolvePasswordHash(opts);
    try {
      await db.batch([
        db.insert(user).values({
          id: authUserId,
          name: opts.name,
          email,
          emailVerified: true,
          username: normalizedUsername,
          displayUsername,
          role: opts.role,
          createdAt: nowDate,
          updatedAt: nowDate,
        }),
        db
          .insert(account)
          .values({
            id: newId(),
            accountId: authUserId,
            providerId: "credential",
            userId: authUserId,
            password: hashedPassword,
            createdAt: nowDate,
            updatedAt: nowDate,
          })
          .onConflictDoUpdate({
            target: [account.providerId, account.accountId],
            set: {
              userId: authUserId,
              password: hashedPassword,
              updatedAt: nowDate,
            },
          }),
      ]);
      return { authUserId, created: true };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      existing = await findExistingUser();
      if (!existing) throw err;
    }
  }

  const existingCred = await db
    .select()
    .from(account)
    .where(and(eq(account.providerId, "credential"), eq(account.accountId, existing.id)))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  const updateUserStmt = db
    .update(user)
    .set({
      name: opts.name,
      username: existing.username ?? normalizedUsername,
      displayUsername: existing.displayUsername ?? displayUsername,
      role: opts.role,
      updatedAt: nowDate,
    })
    .where(eq(user.id, existing.id));

  if (!existingCred || opts.forceResetPassword || !existingCred.password) {
    const hashedPassword = await resolvePasswordHash(opts);
    await db.batch([
      updateUserStmt,
      db
        .insert(account)
        .values({
          id: newId(),
          accountId: existing.id,
          providerId: "credential",
          userId: existing.id,
          password: hashedPassword,
          createdAt: nowDate,
          updatedAt: nowDate,
        })
        .onConflictDoUpdate({
          target: [account.providerId, account.accountId],
          set: {
            userId: existing.id,
            password: hashedPassword,
            updatedAt: nowDate,
          },
        }),
    ]);
    return { authUserId: existing.id, created: !existingCred };
  }

  await updateUserStmt;
  return { authUserId: existing.id, created: false };
}
