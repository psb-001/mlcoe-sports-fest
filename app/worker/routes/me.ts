import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { account, session, students } from "../db";
import { fail, publicSummary, sortStudents, toApiUser } from "../lib";
import {
  type AppEnv,
  rateLimitByUser,
  requireAuth,
  validateJson,
  validateQuery,
} from "../middleware/auth";
import { hashPassword, verifyPassword } from "../password";

export const meRoutes = new Hono<AppEnv>();

const updateProfileSchema = z.object({
  name: z.unknown().optional(),
  phone: z.string({ error: "Enter a valid phone number" }).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ error: "Enter your current password." })
    .min(1, "Enter your current password."),
  newPassword: z
    .string({ error: "New password must be at least 10 characters." })
    .min(10, "New password must be at least 10 characters.")
    .max(128, "New password must be at most 128 characters."),
});

const branchPlayersQuerySchema = z.object({
  branch: z.string().trim().max(64, "Invalid branch filter").optional(),
  search: z.string().trim().max(80, "Search query is too long").optional(),
});

meRoutes.get("/me", requireAuth(), (c) => {
  return c.json(toApiUser(c.get("student")));
});

async function handleUpdateProfile(
  db: AppEnv["Variables"]["db"],
  student: AppEnv["Variables"]["student"],
  body: z.infer<typeof updateProfileSchema>,
) {
  if (body.name !== undefined) {
    fail(400, "Name is set by the organisers and can't be changed here.");
  }

  if (body.phone !== undefined) {
    const phone = body.phone.trim();
    if (phone && !/^\+?[0-9][0-9\s-]{7,19}$/.test(phone)) {
      fail(400, "Enter a valid phone number");
    }
    const updated = await db
      .update(students)
      .set({
        phone: phone || null,
        updatedAt: Date.now(),
      })
      .where(eq(students.id, student.id))
      .returning()
      .then((rows) => rows[0] ?? null);

    return toApiUser(updated ?? { ...student, phone: phone || null });
  }

  return toApiUser(student);
}

meRoutes.patch("/me", requireAuth(), validateJson(updateProfileSchema), async (c) => {
  const updated = await handleUpdateProfile(c.get("db"), c.get("student"), c.req.valid("json"));
  return c.json(updated);
});

meRoutes.patch("/me/profile", requireAuth(), validateJson(updateProfileSchema), async (c) => {
  const updated = await handleUpdateProfile(c.get("db"), c.get("student"), c.req.valid("json"));
  return c.json(updated);
});

meRoutes.post(
  "/me/change-password",
  requireAuth(),
  rateLimitByUser("PWD_CHANGE_LIMITER"),
  validateJson(changePasswordSchema),
  async (c) => {
    const db = c.get("db");
    const student = c.get("student");
    const authSession = c.get("authSession");
    const { currentPassword, newPassword } = c.req.valid("json");

    const credAccount = await db
      .select()
      .from(account)
      .where(and(eq(account.userId, authSession.userId), eq(account.providerId, "credential")))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    if (!credAccount?.password) {
      fail(400, "Password login is not configured for this account.");
    }

    const matches = await verifyPassword({
      hash: credAccount.password,
      password: currentPassword,
    });
    if (!matches) {
      fail(400, "Current password is incorrect.");
    }

    if (newPassword === currentPassword) {
      fail(400, "Choose a different password from your current one.");
    }

    const nextHash = await hashPassword(newPassword);
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);

    // Guard follow-up mutations so they only apply if the CAS update on `account` succeeded.
    const casSucceeded = sql`EXISTS (SELECT 1 FROM ${account} WHERE ${account.id} = ${credAccount.id} AND ${account.password} = ${nextHash})`;

    const revokeOtherSessions = authSession.sessionToken
      ? db
          .delete(session)
          .where(
            and(
              eq(session.userId, authSession.userId),
              ne(session.token, authSession.sessionToken),
              casSucceeded,
            ),
          )
      : db.delete(session).where(and(eq(session.userId, authSession.userId), casSucceeded));

    // Single atomic CAS D1 batch: update credential hash only if unchanged, revoke other sessions, clear must_change_password.
    const [updatedAccounts] = await db.batch([
      db
        .update(account)
        .set({ password: nextHash, updatedAt: nowDate })
        .where(and(eq(account.id, credAccount.id), eq(account.password, credAccount.password)))
        .returning({ id: account.id }),
      revokeOtherSessions,
      db
        .update(students)
        .set({ mustChangePassword: 0, updatedAt: nowMs })
        .where(and(eq(students.id, student.id), casSucceeded)),
    ]);

    if (updatedAccounts.length !== 1) {
      fail(409, "Password was changed concurrently. Please try again.");
    }

    return c.json({ ok: true });
  },
);

meRoutes.get(
  "/branch-players",
  requireAuth({ passwordChanged: true }),
  validateQuery(branchPlayersQuerySchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const query = c.req.valid("query");
    const branch = viewer.role === "admin" ? query.branch || undefined : viewer.branch;
    const search = (query.search ?? "").toLowerCase();

    const rows = branch
      ? await db
          .select({
            id: students.id,
            name: students.name,
            initials: students.initials,
            branch: students.branch,
            year: students.year,
            roll: students.roll,
          })
          .from(students)
          .where(
            and(
              eq(students.role, "student"),
              eq(students.branch, branch),
              isNotNull(students.authUserId),
            ),
          )
      : await db
          .select({
            id: students.id,
            name: students.name,
            initials: students.initials,
            branch: students.branch,
            year: students.year,
            roll: students.roll,
          })
          .from(students)
          .where(and(eq(students.role, "student"), isNotNull(students.authUserId)));

    let sorted = sortStudents([...rows]);
    if (search) {
      sorted = sorted.filter((r) => `${r.name} ${r.roll}`.toLowerCase().includes(search));
    }

    return c.json(sorted.map(publicSummary));
  },
);
