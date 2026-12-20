import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins/jwt";
import { username } from "better-auth/plugins/username";
import { and, eq, or } from "drizzle-orm";
import { type AppDb, account, authSchema, createDb, user } from "./db";
import { type Env, fail, newId, normalizeEmail } from "./lib";
import { hashPassword, verifyPassword } from "./password";

const DEV_FALLBACK_SECRET = "mlcoe-dev-secret-at-least-32-chars-long";

function resolveOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function createAuth(env: Env, requestUrl?: string) {
  const isDev = env.ENVIRONMENT === "development";
  const secret = env.BETTER_AUTH_SECRET?.trim() || (isDev ? DEV_FALLBACK_SECRET : "");
  if (!secret) {
    fail(500, "Server is missing BETTER_AUTH_SECRET configuration.");
  }

  const requestOrigin = resolveOrigin(requestUrl);
  const baseURL = (env.BETTER_AUTH_URL?.trim() || requestOrigin || "http://localhost:8787").replace(/\/+$/, "");

  const trustedSet = new Set<string>();
  const baseOrigin = resolveOrigin(baseURL);
  if (baseOrigin) trustedSet.add(baseOrigin);
  if (requestOrigin) trustedSet.add(requestOrigin);
  if (isDev) {
    trustedSet.add("http://localhost:5173");
    trustedSet.add("http://127.0.0.1:5173");
    trustedSet.add("http://localhost:8787");
    trustedSet.add("http://127.0.0.1:8787");
    trustedSet.add("http://10.*");
    trustedSet.add("http://192.168.*");
  }

  return betterAuth({
    secret,
    baseURL,
    basePath: "/api/auth",
    trustedOrigins: Array.from(trustedSet),
    database: drizzleAdapter(createDb(env.DB), {
      provider: "sqlite",
      schema: authSchema,
    }),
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
          keyPairConfig: { alg: "RS256" },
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
  password: string;
  forceResetPassword?: boolean;
}

/**
 * Idempotently creates or updates a Better Auth `user` + credential `account`
 * directly via Drizzle + WebCrypto PBKDF2-SHA256. Works even with
 * `emailAndPassword.disableSignUp: true` and keeps bulk seeding fast on D1.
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

  const existing = await db
    .select()
    .from(user)
    .where(or(eq(user.username, normalizedUsername), eq(user.email, email)))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  if (existing) {
    const existingCred = await db
      .select()
      .from(account)
      .where(
        and(
          eq(account.userId, existing.id),
          eq(account.providerId, "credential"),
          eq(account.accountId, existing.id),
        ),
      )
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

    if (!existingCred) {
      const hashedPassword = await hashPassword(opts.password);
      await db.batch([
        updateUserStmt,
        db.insert(account).values({
          id: newId(),
          accountId: existing.id,
          providerId: "credential",
          userId: existing.id,
          password: hashedPassword,
          createdAt: nowDate,
          updatedAt: nowDate,
        }),
      ]);
      return { authUserId: existing.id, created: true };
    }

    if (opts.forceResetPassword || !existingCred.password) {
      const hashedPassword = await hashPassword(opts.password);
      await db.batch([
        updateUserStmt,
        db
          .update(account)
          .set({ password: hashedPassword, updatedAt: nowDate })
          .where(eq(account.id, existingCred.id)),
      ]);
      return { authUserId: existing.id, created: false };
    }

    await updateUserStmt;
    return { authUserId: existing.id, created: false };
  }

  const authUserId = newId();
  const hashedPassword = await hashPassword(opts.password);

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
    db.insert(account).values({
      id: newId(),
      accountId: authUserId,
      providerId: "credential",
      userId: authUserId,
      password: hashedPassword,
      createdAt: nowDate,
      updatedAt: nowDate,
    }),
  ]);

  return { authUserId, created: true };
}
