import { and, count, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { provisionAuthUser } from "../auth";
import { session, sportFormats, students, teamMembers, teams } from "../db";
import {
  deriveInitials,
  fail,
  newId,
  normalizeEmail,
  normalizeIdentifier,
  normalizePrn,
  sortStudents,
  toApiUser,
} from "../lib";
import {
  type AppEnv,
  requireAdmin,
  requireAuth,
  requireSeedToken,
  validateJson,
} from "../middleware/auth";

export const adminRoutes = new Hono<AppEnv>();

const seedStudentSchema = z.object({
  username: z.string().trim().min(1, "Student username is required"),
  prn: z.string().optional(),
  email: z.string().optional(),
  name: z.string().trim().min(1, "Student name is required"),
  branch: z.string().trim().min(1, "Student branch is required"),
  year: z.string().trim().min(1, "Student year is required"),
  roll: z.string().trim().min(1, "Student roll is required"),
  phone: z.string().optional(),
  role: z.enum(["student", "admin", "scorer"]).optional(),
  mustChangePassword: z.boolean().optional(),
});

const seedFormatSchema = z.object({
  code: z.string().trim().min(1),
  label: z.string().trim().min(1),
  sport: z.string().trim().min(1),
  squadSize: z.number().int().positive(),
  kind: z.enum(["team", "duo", "single"]),
});

const seedPayloadSchema = z.object({
  students: z.array(seedStudentSchema).optional(),
  formats: z.array(seedFormatSchema).optional(),
  studentTempPassword: z.string().min(8).max(128).optional(),
  adminPassword: z.string().min(8).max(128).optional(),
  scorerPassword: z.string().min(8).max(128).optional(),
  forceResetPassword: z.boolean().optional(),
});

const provisionExistingSchema = z.object({
  studentTempPassword: z.string().min(8).max(128).optional(),
  adminPassword: z.string().min(8).max(128).optional(),
  scorerPassword: z.string().min(8).max(128).optional(),
  limit: z.number().int().min(1).max(20).optional(),
  forceResetPassword: z.boolean().optional(),
});

const resetLoginSchema = z.object({
  prn: z.string({ error: "PRN or username is required" }).trim().min(1, "PRN or username is required"),
  tempPassword: z.string().min(8, "Temporary password must be at least 8 characters").max(128).optional(),
  force: z.boolean().optional(),
});

adminRoutes.get("/admin/stats", requireAuth({ passwordChanged: true }), requireAdmin, async (c) => {
  const db = c.get("db");

  const [teamWithFormats, memberCounts] = await Promise.all([
    db
      .select({
        id: teams.id,
        status: teams.status,
        squadSize: sportFormats.squadSize,
      })
      .from(teams)
      .leftJoin(sportFormats, eq(sportFormats.code, teams.formatCode)),
    db
      .select({
        teamId: teamMembers.teamId,
        n: count(),
      })
      .from(teamMembers)
      .groupBy(teamMembers.teamId),
  ]);

  const countByTeam = new Map<string, number>();
  let totalPlayerSlots = 0;
  for (const row of memberCounts) {
    countByTeam.set(row.teamId, row.n);
    totalPlayerSlots += row.n;
  }

  let fullTeamCount = 0;
  for (const t of teamWithFormats) {
    if (t.status === "full") {
      fullTeamCount++;
      continue;
    }
    const members = countByTeam.get(t.id) ?? 0;
    if (t.squadSize !== null && t.squadSize > 0 && members >= t.squadSize) {
      fullTeamCount++;
    }
  }

  return c.json({
    fullTeamCount,
    totalTeamCount: teamWithFormats.length,
    totalPlayerSlots,
  });
});

adminRoutes.get(
  "/admin/registrations",
  requireAuth({ passwordChanged: true }),
  requireAdmin,
  async (c) => {
    const db = c.get("db");
    const rows = await db.select().from(students);

    return c.json(
      sortStudents([...rows]).map((r) => ({
        _id: r.id,
        email: r.email,
        name: r.name,
        branch: r.branch,
        year: r.year,
        roll: r.roll,
        prn: r.prn,
        role: r.role,
        claimed: r.authUserId !== null,
        claimedAt: r.claimedAt,
      })),
    );
  },
);

adminRoutes.get(
  "/admin/students",
  requireAuth({ passwordChanged: true }),
  requireAdmin,
  async (c) => {
    const db = c.get("db");
    const branch = c.req.query("branch") || undefined;
    const search = (c.req.query("search") ?? "").trim().toLowerCase();

    const rows = branch
      ? await db
          .select()
          .from(students)
          .where(and(eq(students.branch, branch), isNotNull(students.authUserId)))
      : await db.select().from(students).where(isNotNull(students.authUserId));

    let list = sortStudents([...rows]);
    if (search) {
      list = list.filter((r) =>
        `${r.name} ${r.email ?? ""} ${r.prn ?? ""}`.toLowerCase().includes(search),
      );
    }

    return c.json(list.map(toApiUser));
  },
);

adminRoutes.post("/admin/seed", requireSeedToken, validateJson(seedPayloadSchema), async (c) => {
  const db = c.get("db");
  const body = c.req.valid("json");
  const now = Date.now();

  const studentPwd = body.studentTempPassword?.trim() || c.env.SPORTS_STUDENT_TEMP_PASSWORD?.trim();
  const adminPwd = body.adminPassword?.trim() || c.env.ADMIN_PASSWORD?.trim();
  const scorerPwd = body.scorerPassword?.trim() || c.env.SCORER_PASSWORD?.trim() || adminPwd;

  let formatsInserted = 0;
  if (body.formats && body.formats.length > 0) {
    const existingFormats = await db.select({ code: sportFormats.code }).from(sportFormats);
    const existingCodes = new Set(existingFormats.map((f) => f.code));

    for (const [i, f] of body.formats.entries()) {
      const isNew = !existingCodes.has(f.code);
      await db
        .insert(sportFormats)
        .values({
          code: f.code,
          label: f.label,
          sport: f.sport,
          squadSize: f.squadSize,
          kind: f.kind,
          sortOrder: i,
        })
        .onConflictDoUpdate({
          target: sportFormats.code,
          set: {
            label: f.label,
            sport: f.sport,
            squadSize: f.squadSize,
            kind: f.kind,
            sortOrder: i,
          },
        });
      if (isNew) {
        formatsInserted++;
        existingCodes.add(f.code);
      }
    }
  }

  let inserted = 0;
  let skipped = 0;
  let provisioned = 0;
  let alreadyProvisioned = 0;

  for (const s of body.students ?? []) {
    const role = s.role ?? "student";
    const storedUsername =
      role === "student" ? normalizeIdentifier(s.username) : s.username.trim().toLowerCase();
    const prn = s.prn ? normalizePrn(s.prn) : null;
    const email = s.email ? normalizeEmail(s.email) : null;

    if (!storedUsername && !prn && !email) {
      skipped++;
      continue;
    }

    const passwordForRole =
      role === "admin" ? adminPwd : role === "scorer" ? scorerPwd : studentPwd;

    let authUserId: string | null = null;
    if (passwordForRole) {
      const authResult = await provisionAuthUser(db, {
        username: storedUsername || prn || email || s.username,
        displayUsername: role === "student" ? (prn ?? storedUsername) : storedUsername,
        email,
        name: s.name,
        role,
        password: passwordForRole,
        forceResetPassword: body.forceResetPassword,
      });
      authUserId = authResult.authUserId;
      if (authResult.created) provisioned++;
      else alreadyProvisioned++;
    }

    const lowerUsername = (storedUsername || prn || email || "").toLowerCase();
    const conditions = [sql`LOWER(${students.username}) = ${lowerUsername}`];
    if (prn) conditions.push(eq(students.prn, prn));
    if (email) conditions.push(eq(students.email, email));

    const existing = await db
      .select()
      .from(students)
      .where(conditions.length === 1 ? conditions[0] : or(...conditions))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    if (existing) {
      const nextAuthUserId = existing.authUserId ?? authUserId;
      const newlyLinked = !existing.authUserId && !!nextAuthUserId;
      await db
        .update(students)
        .set({
          prn: existing.prn ?? prn,
          email: existing.email ?? email,
          phone: existing.phone ?? (s.phone?.trim() || null),
          authUserId: nextAuthUserId,
          claimedAt: newlyLinked ? (existing.claimedAt ?? now) : existing.claimedAt,
          ...((newlyLinked || body.forceResetPassword) && role === "student"
            ? { mustChangePassword: 1 }
            : {}),
          updatedAt: now,
        })
        .where(eq(students.id, existing.id));
      skipped++;
      continue;
    }

    const defaultMustChange =
      s.mustChangePassword !== undefined ? (s.mustChangePassword ? 1 : 0) : role === "student" ? 1 : 0;

    await db.insert(students).values({
      id: newId(),
      username: storedUsername || prn || email!,
      prn,
      email,
      authUserId,
      claimedAt: authUserId ? now : null,
      name: s.name,
      initials: deriveInitials(s.name),
      branch: s.branch,
      year: s.year,
      roll: s.roll,
      phone: s.phone?.trim() || null,
      role,
      mustChangePassword: defaultMustChange,
      createdAt: now,
      updatedAt: now,
    });
    inserted++;
  }

  return c.json({
    inserted,
    skipped,
    formatsInserted,
    provisioned,
    alreadyProvisioned,
  });
});

// Provision Better Auth credentials directly for students/staff already present
// in D1 (`auth_user_id IS NULL`) in small Workers-Free-safe batches. Lets
// organisers migrate EVERY student in D1 (no 100-user cap, no JSON needed).
adminRoutes.post(
  "/admin/provision-existing",
  requireSeedToken,
  validateJson(provisionExistingSchema),
  async (c) => {
    const db = c.get("db");
    const body = c.req.valid("json");
    const limit = body.limit ?? 10;
    const now = Date.now();

    const studentPwd = body.studentTempPassword?.trim() || c.env.SPORTS_STUDENT_TEMP_PASSWORD?.trim();
    const adminPwd = body.adminPassword?.trim() || c.env.ADMIN_PASSWORD?.trim();
    const scorerPwd = body.scorerPassword?.trim() || c.env.SCORER_PASSWORD?.trim() || adminPwd;

    if (!studentPwd) {
      fail(400, "studentTempPassword (or Worker secret SPORTS_STUDENT_TEMP_PASSWORD) is required.");
    }

    const batch = await db
      .select()
      .from(students)
      .where(isNull(students.authUserId))
      .limit(limit);

    let provisioned = 0;
    let alreadyProvisioned = 0;
    let skipped = 0;

    for (const row of batch) {
      const pwd =
        row.role === "admin" ? adminPwd : row.role === "scorer" ? scorerPwd : studentPwd;
      if (!pwd) {
        skipped++;
        continue;
      }

      const authResult = await provisionAuthUser(db, {
        username: row.username,
        displayUsername: row.prn ?? row.username,
        email: row.email,
        name: row.name,
        role: row.role,
        password: pwd,
        forceResetPassword: body.forceResetPassword,
      });

      await db
        .update(students)
        .set({
          authUserId: authResult.authUserId,
          claimedAt: row.claimedAt ?? now,
          ...(row.role === "student" ? { mustChangePassword: 1 } : {}),
          updatedAt: now,
        })
        .where(eq(students.id, row.id));

      if (authResult.created) provisioned++;
      else alreadyProvisioned++;
    }

    const [remainingRow, totalRow] = await Promise.all([
      db.select({ n: count() }).from(students).where(isNull(students.authUserId)),
      db.select({ n: count() }).from(students),
    ]);

    return c.json({
      processed: batch.length,
      provisioned,
      alreadyProvisioned,
      skipped,
      remaining: remainingRow[0]?.n ?? 0,
      totalStudents: totalRow[0]?.n ?? 0,
    });
  },
);

adminRoutes.post(
  "/admin/reset-login",
  requireSeedToken,
  validateJson(resetLoginSchema),
  async (c) => {
    const db = c.get("db");
    const body = c.req.valid("json");
    const prn = normalizePrn(body.prn);
    const lower = body.prn.trim().toLowerCase();

    const row = await db
      .select()
      .from(students)
      .where(or(eq(students.prn, prn), sql`LOWER(${students.username}) = ${lower}`))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    if (!row) {
      return c.json({ reset: false, reason: "No student row for this PRN." });
    }

    if (row.mustChangePassword === 0 && !body.force) {
      return c.json({
        reset: false,
        reason:
          "This student already set their own password. Do not reset — ask them to use it (or pass force: true to override).",
      });
    }

    const fallbackPassword =
      row.role === "admin"
        ? c.env.ADMIN_PASSWORD
        : row.role === "scorer"
          ? (c.env.SCORER_PASSWORD ?? c.env.ADMIN_PASSWORD)
          : c.env.SPORTS_STUDENT_TEMP_PASSWORD;
    const tempPassword = body.tempPassword?.trim() || fallbackPassword?.trim();

    if (!tempPassword) {
      fail(
        400,
        "Temporary password is required (pass tempPassword or configure SPORTS_STUDENT_TEMP_PASSWORD).",
      );
    }

    const { authUserId } = await provisionAuthUser(db, {
      username: row.username,
      displayUsername: row.prn ?? row.username,
      email: row.email,
      name: row.name,
      role: row.role,
      password: tempPassword,
      forceResetPassword: true,
    });

    const now = Date.now();
    await db.batch([
      db.delete(session).where(eq(session.userId, authUserId)),
      db
        .update(students)
        .set({
          authUserId,
          claimedAt: row.claimedAt ?? now,
          mustChangePassword: 1,
          updatedAt: now,
        })
        .where(eq(students.id, row.id)),
    ]);

    return c.json({
      reset: true,
      reason: "Login reset. Student can now log in with PRN + the temporary password.",
    });
  },
);
