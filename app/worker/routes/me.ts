import { and, eq, isNotNull, ne } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { account, session, students } from "../db";
import { fail, publicSummary, sortStudents, toApiUser } from "../lib";
import { type AppEnv, requireAuth, validateJson } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../password";

export const meRoutes = new Hono<AppEnv>();

const updateProfileSchema = z.object({
  name: z.unknown().optional(),
  phone: z.string({ error: "Enter a valid phone number" }).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string({ error: "Enter your current password." }).min(1, "Enter your current password."),
  newPassword: z
    .string({ error: "New password must be at least 10 characters." })
    .min(10, "New password must be at least 10 characters.")
    .max(128, "New password must be at most 128 characters."),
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
    await db
      .update(students)
      .set({
        phone: phone || null,
        updatedAt: Date.now(),
      })
      .where(eq(students.id, student.id));
  }

  const fresh = await db
    .select()
    .from(students)
    .where(eq(students.id, student.id))
    .limit(1)
    .then((rows) => rows[0] ?? student);

  return toApiUser(fresh);
}

meRoutes.patch("/me", requireAuth(), validateJson(updateProfileSchema), async (c) => {
  const updated = await handleUpdateProfile(c.get("db"), c.get("student"), c.req.valid("json"));
  return c.json(updated);
});

meRoutes.patch("/me/profile", requireAuth(), validateJson(updateProfileSchema), async (c) => {
  const updated = await handleUpdateProfile(c.get("db"), c.get("student"), c.req.valid("json"));
  return c.json(updated);
});

meRoutes.post("/me/change-password", requireAuth(), validateJson(changePasswordSchema), async (c) => {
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

  const revokeOtherSessions = authSession.sessionToken
    ? db
        .delete(session)
        .where(and(eq(session.userId, authSession.userId), ne(session.token, authSession.sessionToken)))
    : db.delete(session).where(eq(session.userId, authSession.userId));

  // Atomic D1 batch: update credential hash, revoke other sessions, and clear must_change_password.
  await db.batch([
    db
      .update(account)
      .set({ password: nextHash, updatedAt: nowDate })
      .where(eq(account.id, credAccount.id)),
    revokeOtherSessions,
    db
      .update(students)
      .set({ mustChangePassword: 0, updatedAt: nowMs })
      .where(eq(students.id, student.id)),
  ]);

  return c.json({ ok: true });
});

meRoutes.get("/branch-players", requireAuth({ passwordChanged: true }), async (c) => {
  const db = c.get("db");
  const viewer = c.get("student");
  const branch = viewer.role === "admin" ? c.req.query("branch") || undefined : viewer.branch;

  const rows = branch
    ? await db
        .select()
        .from(students)
        .where(
          and(
            eq(students.role, "student"),
            eq(students.branch, branch),
            isNotNull(students.authUserId),
          ),
        )
    : await db
        .select()
        .from(students)
        .where(and(eq(students.role, "student"), isNotNull(students.authUserId)));

  return c.json(sortStudents([...rows]).map(publicSummary));
});
