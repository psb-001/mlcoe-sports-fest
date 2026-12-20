import {
  type SQL,
  and,
  asc,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import * as z from "zod";
import {
  type AppDb,
  type AuthAccountRow,
  type AuthUserRow,
  type StudentRow,
  account,
  session,
  sportFormats,
  students,
  teamMembers,
  teams,
  user,
} from "../db";
import {
  PBKDF2_HASH_REGEX,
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
  validateQuery,
} from "../middleware/auth";
import { hashPassword, isValidPbkdf2Hash } from "../password";
import { queryInChunks } from "../services/teams";
import { invalidateFormatsEdgeCache } from "./formats";

export const adminRoutes = new Hono<AppEnv>();

const pbkdf2HashSchema = z
  .string()
  .regex(PBKDF2_HASH_REGEX, "Invalid PBKDF2 password hash")
  .refine(isValidPbkdf2Hash, "Invalid PBKDF2 password hash");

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
  passwordHash: pbkdf2HashSchema.optional(),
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
  afterId: z.string().trim().min(1).max(128).optional(),
  precomputedHashes: z
    .object({
      student: z.array(pbkdf2HashSchema).max(20).optional(),
      admin: pbkdf2HashSchema.optional(),
      scorer: pbkdf2HashSchema.optional(),
    })
    .optional(),
});

const resetLoginSchema = z.object({
  prn: z
    .string({ error: "PRN or username is required" })
    .trim()
    .min(1, "PRN or username is required"),
  tempPassword: z
    .string()
    .min(8, "Temporary password must be at least 8 characters")
    .max(128)
    .optional(),
  force: z.boolean().optional(),
});

const adminStudentsQuerySchema = z.object({
  branch: z.string().trim().max(64, "Invalid branch filter").optional(),
  search: z.string().trim().max(80, "Search query is too long").optional(),
});

async function commitBatches(db: AppDb, stmts: BatchItem<"sqlite">[], maxPerBatch = 80) {
  for (let i = 0; i < stmts.length; i += maxPerBatch) {
    const slice = stmts.slice(i, i + maxPerBatch);
    if (slice.length > 0) {
      await db.batch(slice as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
    }
  }
}

/** Commit FK-ordered write statements (`user` -> `account` -> `students` / `session`) in 1–2 D1 batches. */
async function commitOrderedAuthWrites(
  db: AppDb,
  userStmts: BatchItem<"sqlite">[],
  followupStmts: BatchItem<"sqlite">[],
) {
  const total = userStmts.length + followupStmts.length;
  if (total === 0) return;
  if (total <= 80) {
    const combined = [...userStmts, ...followupStmts];
    await db.batch(combined as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
    return;
  }
  await commitBatches(db, userStmts, 80);
  await commitBatches(db, followupStmts, 80);
}

/** Bulk-prefetch Better Auth `user` rows matching any of the supplied IDs, usernames, or emails. */
async function prefetchAuthUsers(
  db: AppDb,
  opts: { ids?: string[]; usernames: string[]; emails: string[] },
): Promise<AuthUserRow[]> {
  const uniqueIds = Array.from(new Set((opts.ids ?? []).filter(Boolean)));
  const uniqueUsernames = Array.from(new Set(opts.usernames.filter(Boolean)));
  const uniqueEmails = Array.from(new Set(opts.emails.filter(Boolean)));
  const totalParams = uniqueIds.length + uniqueUsernames.length + uniqueEmails.length;
  if (totalParams === 0) return [];

  if (totalParams <= 90) {
    const clauses: SQL[] = [];
    if (uniqueIds.length > 0) clauses.push(inArray(user.id, uniqueIds));
    if (uniqueUsernames.length > 0) clauses.push(inArray(user.username, uniqueUsernames));
    if (uniqueEmails.length > 0) clauses.push(inArray(user.email, uniqueEmails));
    return db
      .select()
      .from(user)
      .where(clauses.length === 1 ? clauses[0] : or(...clauses));
  }

  const [byId, byUsername, byEmail] = await Promise.all([
    queryInChunks(uniqueIds, (chunk) => db.select().from(user).where(inArray(user.id, chunk))),
    queryInChunks(uniqueUsernames, (chunk) =>
      db.select().from(user).where(inArray(user.username, chunk)),
    ),
    queryInChunks(uniqueEmails, (chunk) =>
      db.select().from(user).where(inArray(user.email, chunk)),
    ),
  ]);
  const dedup = new Map<string, AuthUserRow>();
  for (const row of [...byId, ...byUsername, ...byEmail]) dedup.set(row.id, row);
  return Array.from(dedup.values());
}

/** Bulk-prefetch D1 `students` rows matching any of the supplied lowercase usernames, PRNs, or emails. */
async function prefetchStudents(
  db: AppDb,
  opts: { lowerUsernames: string[]; prns: string[]; emails: string[] },
): Promise<StudentRow[]> {
  const uniqueLower = Array.from(new Set(opts.lowerUsernames.filter(Boolean)));
  const uniquePrns = Array.from(new Set(opts.prns.filter(Boolean)));
  const uniqueEmails = Array.from(new Set(opts.emails.filter(Boolean)));
  const totalParams = uniqueLower.length + uniquePrns.length + uniqueEmails.length;
  if (totalParams === 0) return [];

  if (totalParams <= 90) {
    const clauses: SQL[] = [];
    if (uniqueLower.length > 0) clauses.push(inArray(sql`LOWER(${students.username})`, uniqueLower));
    if (uniquePrns.length > 0) clauses.push(inArray(students.prn, uniquePrns));
    if (uniqueEmails.length > 0) clauses.push(inArray(students.email, uniqueEmails));
    return db
      .select()
      .from(students)
      .where(clauses.length === 1 ? clauses[0] : or(...clauses));
  }

  const [byUsername, byPrn, byEmail] = await Promise.all([
    queryInChunks(uniqueLower, (chunk) =>
      db.select().from(students).where(inArray(sql`LOWER(${students.username})`, chunk)),
    ),
    queryInChunks(uniquePrns, (chunk) =>
      db.select().from(students).where(inArray(students.prn, chunk)),
    ),
    queryInChunks(uniqueEmails, (chunk) =>
      db.select().from(students).where(inArray(students.email, chunk)),
    ),
  ]);
  const dedup = new Map<string, StudentRow>();
  for (const row of [...byUsername, ...byPrn, ...byEmail]) dedup.set(row.id, row);
  return Array.from(dedup.values());
}

adminRoutes.get("/admin/stats", requireAuth({ passwordChanged: true }), requireAdmin, async (c) => {
  const db = c.get("db");

  const [teamStatsRows, slotStatsRows] = await Promise.all([
    db
      .select({
        totalTeamCount: sql<number>`COUNT(*)`,
        fullTeamCount: sql<number>`COALESCE(SUM(CASE WHEN ${teams.status} = 'full' OR (${sportFormats.squadSize} IS NOT NULL AND ${sportFormats.squadSize} > 0 AND (SELECT COUNT(*) FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${teams.id}) >= ${sportFormats.squadSize}) THEN 1 ELSE 0 END), 0)`,
      })
      .from(teams)
      .leftJoin(sportFormats, eq(sportFormats.code, teams.formatCode)),
    db.select({ totalPlayerSlots: count() }).from(teamMembers),
  ]);

  return c.json({
    fullTeamCount: Number(teamStatsRows[0]?.fullTeamCount ?? 0),
    totalTeamCount: Number(teamStatsRows[0]?.totalTeamCount ?? 0),
    totalPlayerSlots: Number(slotStatsRows[0]?.totalPlayerSlots ?? 0),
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
        claimed: r.claimedAt !== null,
        claimedAt: r.claimedAt,
      })),
    );
  },
);

adminRoutes.get(
  "/admin/students",
  requireAuth({ passwordChanged: true }),
  requireAdmin,
  validateQuery(adminStudentsQuerySchema),
  async (c) => {
    const db = c.get("db");
    const query = c.req.valid("query");
    const branch = query.branch || undefined;
    const search = (query.search ?? "").toLowerCase();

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
  const nowDate = new Date(now);

  const studentPwd = body.studentTempPassword?.trim() || c.env.SPORTS_STUDENT_TEMP_PASSWORD?.trim();
  const adminPwd = body.adminPassword?.trim() || c.env.ADMIN_PASSWORD?.trim();
  const scorerPwd = body.scorerPassword?.trim() || c.env.SCORER_PASSWORD?.trim() || adminPwd;

  // 1. Batch ALL sport_formats upserts into ONE db.batch(...) (1-2 D1 queries total).
  let formatsInserted = 0;
  if (body.formats && body.formats.length > 0) {
    const existingFormats = await db.select({ code: sportFormats.code }).from(sportFormats);
    const existingCodes = new Set(existingFormats.map((f) => f.code));

    const formatStmts: BatchItem<"sqlite">[] = body.formats.map((f, i) => {
      if (!existingCodes.has(f.code)) {
        formatsInserted++;
        existingCodes.add(f.code);
      }
      return db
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
    });

    await commitBatches(db, formatStmts, 80);
    await invalidateFormatsEdgeCache(c.req.url);
  }

  let inserted = 0;
  let skipped = 0;
  let provisioned = 0;
  let alreadyProvisioned = 0;

  const incomingStudents = body.students ?? [];
  if (incomingStudents.length === 0) {
    return c.json({
      inserted,
      skipped,
      formatsInserted,
      provisioned,
      alreadyProvisioned,
    });
  }

  // 2. Normalize all student entries in memory before bulk-prefetching existing rows.
  interface NormalizedSeedStudent {
    role: "student" | "admin" | "scorer";
    storedUsername: string;
    effectiveUsername: string;
    lowerUsername: string;
    authUsername: string;
    displayUsername: string;
    prn: string | null;
    email: string | null;
    authEmail: string;
    name: string;
    branch: string;
    year: string;
    roll: string;
    phone: string | null;
    mustChangePassword?: boolean;
    passwordHash?: string;
    passwordPlaintext?: string;
  }

  const normalizedEntries: NormalizedSeedStudent[] = [];
  for (const s of incomingStudents) {
    const role = s.role ?? "student";
    const storedUsername =
      role === "student" ? normalizeIdentifier(s.username) : s.username.trim().toLowerCase();
    const prn = s.prn ? normalizePrn(s.prn) : null;
    const email = s.email ? normalizeEmail(s.email) : null;
    const effectiveUsername = storedUsername || prn || email || "";

    if (!effectiveUsername) {
      skipped++;
      continue;
    }

    const authUsername = effectiveUsername.trim().toLowerCase();
    const displayUsername = (role === "student" ? (prn ?? storedUsername) : storedUsername).trim();
    const authEmail = email ?? `${authUsername}@students.mlcoe.local`;
    const passwordPlaintext =
      role === "admin" ? adminPwd : role === "scorer" ? scorerPwd : studentPwd;

    normalizedEntries.push({
      role,
      storedUsername,
      effectiveUsername,
      lowerUsername: authUsername,
      authUsername,
      displayUsername,
      prn,
      email,
      authEmail,
      name: s.name,
      branch: s.branch,
      year: s.year,
      roll: s.roll,
      phone: s.phone?.trim() || null,
      mustChangePassword: s.mustChangePassword,
      passwordHash: s.passwordHash,
      passwordPlaintext,
    });
  }

  // 3. Bulk-prefetch existing `students`, `user`, and credential `account` rows (3 SELECTs total).
  const [existingStudents, existingUsersInitial] = await Promise.all([
    prefetchStudents(db, {
      lowerUsernames: normalizedEntries.map((e) => e.lowerUsername),
      prns: normalizedEntries.map((e) => e.prn ?? "").filter(Boolean),
      emails: normalizedEntries.map((e) => e.email ?? "").filter(Boolean),
    }),
    prefetchAuthUsers(db, {
      usernames: normalizedEntries.map((e) => e.authUsername),
      emails: normalizedEntries.map((e) => e.authEmail),
    }),
  ]);

  const userById = new Map<string, AuthUserRow>();
  const userByUsername = new Map<string, AuthUserRow>();
  const userByEmail = new Map<string, AuthUserRow>();
  const indexUser = (u: AuthUserRow) => {
    userById.set(u.id, u);
    if (u.username) userByUsername.set(u.username.toLowerCase(), u);
    userByEmail.set(u.email.toLowerCase(), u);
  };
  for (const u of existingUsersInitial) indexUser(u);

  // Also ensure any already-linked student.authUserId not found by username/email is indexed.
  const missingLinkedUserIds = existingStudents
    .map((s) => s.authUserId)
    .filter((id): id is string => Boolean(id && !userById.has(id)));
  if (missingLinkedUserIds.length > 0) {
    const linkedUsers = await prefetchAuthUsers(db, {
      ids: missingLinkedUserIds,
      usernames: [],
      emails: [],
    });
    for (const u of linkedUsers) indexUser(u);
  }

  const allKnownUserIds = Array.from(userById.keys());
  const existingCredRows =
    allKnownUserIds.length > 0
      ? await queryInChunks(allKnownUserIds, (chunk) =>
          db
            .select()
            .from(account)
            .where(and(eq(account.providerId, "credential"), inArray(account.userId, chunk))),
        )
      : [];

  const credByUserId = new Map<string, AuthAccountRow>();
  for (const cRow of existingCredRows) {
    credByUserId.set(cRow.userId, cRow);
  }

  const studentByLowerUsername = new Map<string, StudentRow>();
  const studentByPrn = new Map<string, StudentRow>();
  const studentByEmail = new Map<string, StudentRow>();
  const indexStudent = (row: StudentRow) => {
    studentByLowerUsername.set(row.username.toLowerCase(), row);
    if (row.prn) studentByPrn.set(row.prn, row);
    if (row.email) studentByEmail.set(row.email.toLowerCase(), row);
  };
  for (const row of existingStudents) indexStudent(row);

  // 4. Plan all writes in memory (0ms PBKDF2 when `passwordHash` is supplied).
  const userStmts: BatchItem<"sqlite">[] = [];
  const accountStmts: BatchItem<"sqlite">[] = [];
  const studentStmts: BatchItem<"sqlite">[] = [];
  const forceResetUserIds: string[] = [];

  for (const entry of normalizedEntries) {
    const existingStudent =
      studentByLowerUsername.get(entry.lowerUsername) ??
      (entry.prn ? studentByPrn.get(entry.prn) : undefined) ??
      (entry.email ? studentByEmail.get(entry.email) : undefined) ??
      null;

    const wantsAuth = Boolean(entry.passwordHash || entry.passwordPlaintext);
    let authUserId: string | null = existingStudent?.authUserId ?? null;

    if (wantsAuth) {
      const existingUser =
        (existingStudent?.authUserId ? userById.get(existingStudent.authUserId) : undefined) ??
        userByUsername.get(entry.authUsername) ??
        userByEmail.get(entry.authEmail) ??
        null;

      if (!existingUser) {
        const newAuthUserId = newId();
        const hashedPassword = entry.passwordHash ?? (await hashPassword(entry.passwordPlaintext!));

        userStmts.push(
          db.insert(user).values({
            id: newAuthUserId,
            name: entry.name,
            email: entry.authEmail,
            emailVerified: true,
            username: entry.authUsername,
            displayUsername: entry.displayUsername,
            role: entry.role,
            createdAt: nowDate,
            updatedAt: nowDate,
          }),
        );
        accountStmts.push(
          db
            .insert(account)
            .values({
              id: newId(),
              accountId: newAuthUserId,
              providerId: "credential",
              userId: newAuthUserId,
              password: hashedPassword,
              createdAt: nowDate,
              updatedAt: nowDate,
            })
            .onConflictDoUpdate({
              target: [account.providerId, account.accountId],
              set: {
                userId: newAuthUserId,
                password: hashedPassword,
                updatedAt: nowDate,
              },
            }),
        );

        indexUser({
          id: newAuthUserId,
          name: entry.name,
          email: entry.authEmail,
          emailVerified: true,
          image: null,
          createdAt: nowDate,
          updatedAt: nowDate,
          username: entry.authUsername,
          displayUsername: entry.displayUsername,
          role: entry.role,
        });
        credByUserId.set(newAuthUserId, {
          id: newAuthUserId,
          accountId: newAuthUserId,
          providerId: "credential",
          userId: newAuthUserId,
          accessToken: null,
          refreshToken: null,
          idToken: null,
          accessTokenExpiresAt: null,
          refreshTokenExpiresAt: null,
          scope: null,
          password: hashedPassword,
          createdAt: nowDate,
          updatedAt: nowDate,
        });

        authUserId = newAuthUserId;
        provisioned++;
      } else {
        authUserId = existingUser.id;
        const existingCred = credByUserId.get(existingUser.id) ?? null;

        userStmts.push(
          db
            .update(user)
            .set({
              name: entry.name,
              username: existingUser.username ?? entry.authUsername,
              displayUsername: existingUser.displayUsername ?? entry.displayUsername,
              role: entry.role,
              updatedAt: nowDate,
            })
            .where(eq(user.id, existingUser.id)),
        );

        if (!existingCred || body.forceResetPassword || !existingCred.password) {
          const hashedPassword =
            entry.passwordHash ?? (await hashPassword(entry.passwordPlaintext!));

          accountStmts.push(
            existingCred
              ? db
                  .update(account)
                  .set({ password: hashedPassword, updatedAt: nowDate })
                  .where(eq(account.id, existingCred.id))
              : db
                  .insert(account)
                  .values({
                    id: newId(),
                    accountId: existingUser.id,
                    providerId: "credential",
                    userId: existingUser.id,
                    password: hashedPassword,
                    createdAt: nowDate,
                    updatedAt: nowDate,
                  })
                  .onConflictDoUpdate({
                    target: [account.providerId, account.accountId],
                    set: {
                      userId: existingUser.id,
                      password: hashedPassword,
                      updatedAt: nowDate,
                    },
                  }),
          );

          credByUserId.set(existingUser.id, {
            id: existingCred?.id ?? existingUser.id,
            accountId: existingUser.id,
            providerId: "credential",
            userId: existingUser.id,
            accessToken: null,
            refreshToken: null,
            idToken: null,
            accessTokenExpiresAt: null,
            refreshTokenExpiresAt: null,
            scope: null,
            password: hashedPassword,
            createdAt: nowDate,
            updatedAt: nowDate,
          });

          if (body.forceResetPassword) {
            forceResetUserIds.push(existingUser.id);
          }
          if (!existingCred) provisioned++;
          else alreadyProvisioned++;
        } else {
          alreadyProvisioned++;
        }
      }
    }

    if (existingStudent) {
      const nextAuthUserId = existingStudent.authUserId ?? authUserId;
      const newlyLinked = !existingStudent.authUserId && Boolean(nextAuthUserId);
      studentStmts.push(
        db
          .update(students)
          .set({
            prn: existingStudent.prn ?? entry.prn,
            email: existingStudent.email ?? entry.email,
            phone: existingStudent.phone ?? entry.phone,
            authUserId: nextAuthUserId,
            // Do NOT set claimedAt during seeding/provisioning — resolveStudent sets it on first /api/me.
            ...((newlyLinked || body.forceResetPassword) && entry.role === "student"
              ? { mustChangePassword: 1 }
              : {}),
            updatedAt: now,
          })
          .where(eq(students.id, existingStudent.id)),
      );
      existingStudent.authUserId = nextAuthUserId;
      skipped++;
      continue;
    }

    const defaultMustChange =
      entry.mustChangePassword !== undefined
        ? entry.mustChangePassword
          ? 1
          : 0
        : entry.role === "student"
          ? 1
          : 0;
    const newStudentRow: StudentRow = {
      id: newId(),
      username: entry.effectiveUsername,
      prn: entry.prn,
      email: entry.email,
      authUserId,
      claimedAt: null, // Accurately reflects first real login via resolveStudent
      name: entry.name,
      initials: deriveInitials(entry.name),
      branch: entry.branch,
      year: entry.year,
      roll: entry.roll,
      phone: entry.phone,
      role: entry.role,
      mustChangePassword: defaultMustChange,
      createdAt: now,
      updatedAt: now,
    };
    studentStmts.push(db.insert(students).values(newStudentRow));
    indexStudent(newStudentRow);
    inserted++;
  }

  const revokeStmts: BatchItem<"sqlite">[] = [];
  for (let i = 0; i < forceResetUserIds.length; i += 80) {
    revokeStmts.push(
      db.delete(session).where(inArray(session.userId, forceResetUserIds.slice(i, i + 80))),
    );
  }

  // 5. Commit all writes in 1-2 atomic D1 batches (user first -> account + students + session revokes).
  await commitOrderedAuthWrites(db, userStmts, [...accountStmts, ...studentStmts, ...revokeStmts]);

  return c.json({
    inserted,
    skipped,
    formatsInserted,
    provisioned,
    alreadyProvisioned,
  });
});

// Provision Better Auth credentials directly for students/staff already present
// in D1 in Workers-Free-safe batched queries (~5 D1 queries per 20-student batch
// and 0ms PBKDF2 when `precomputedHashes` is supplied).
adminRoutes.post(
  "/admin/provision-existing",
  requireSeedToken,
  validateJson(provisionExistingSchema),
  async (c) => {
    const db = c.get("db");
    const body = c.req.valid("json");
    const limit = body.limit ?? 10;
    const forceReset = body.forceResetPassword === true;
    const now = Date.now();
    const nowDate = new Date(now);

    const studentPwd =
      body.studentTempPassword?.trim() || c.env.SPORTS_STUDENT_TEMP_PASSWORD?.trim();
    const adminPwd = body.adminPassword?.trim() || c.env.ADMIN_PASSWORD?.trim();
    const scorerPwd = body.scorerPassword?.trim() || c.env.SCORER_PASSWORD?.trim() || adminPwd;

    const studentHashes = body.precomputedHashes?.student ?? [];
    const adminHash = body.precomputedHashes?.admin;
    const scorerHash = body.precomputedHashes?.scorer;

    const eligibleRoles: ("student" | "admin" | "scorer")[] = [];
    if (studentPwd || studentHashes.length > 0) eligibleRoles.push("student");
    if (adminPwd || adminHash) eligibleRoles.push("admin");
    if (scorerPwd || scorerHash) eligibleRoles.push("scorer");

    if (eligibleRoles.length === 0) {
      fail(
        400,
        "studentTempPassword, precomputedHashes, or Worker secret SPORTS_STUDENT_TEMP_PASSWORD is required.",
      );
    }

    // 1. Select batch of eligible students:
    //    - forceResetPassword=true: paginate ALL eligible rows by `id > afterId` ordered by `asc(id)`.
    //    - forceResetPassword=false: filter `auth_user_id IS NULL` AND eligible roles (prevents stalling on missing adminPassword).
    const batchConditions: SQL[] = [inArray(students.role, eligibleRoles)];
    if (!forceReset) {
      batchConditions.push(isNull(students.authUserId));
    }
    if (body.afterId) {
      batchConditions.push(gt(students.id, body.afterId));
    }

    const batch = await db
      .select()
      .from(students)
      .where(and(...batchConditions))
      .orderBy(asc(students.id))
      .limit(limit);

    if (batch.length === 0) {
      const [remainingRow, totalRow] = await Promise.all([
        forceReset
          ? Promise.resolve([{ n: 0 }])
          : db
              .select({ n: count() })
              .from(students)
              .where(and(isNull(students.authUserId), inArray(students.role, eligibleRoles))),
        db.select({ n: count() }).from(students),
      ]);
      return c.json({
        processed: 0,
        provisioned: 0,
        alreadyProvisioned: 0,
        skipped: 0,
        remaining: Number(remainingRow[0]?.n ?? 0),
        totalStudents: Number(totalRow[0]?.n ?? 0),
        nextCursor: null,
      });
    }

    // 2. Bulk-prefetch existing `user` + credential `account` rows for the entire batch (1-2 SELECTs).
    const normalizedMeta = batch.map((row) => {
      const authUsername = row.username.trim().toLowerCase();
      const displayUsername = (row.prn ?? row.username).trim();
      const authEmail = row.email?.trim()
        ? normalizeEmail(row.email)
        : `${authUsername}@students.mlcoe.local`;
      return { row, authUsername, displayUsername, authEmail };
    });

    const existingUsers = await prefetchAuthUsers(db, {
      ids: batch.map((r) => r.authUserId ?? "").filter(Boolean),
      usernames: normalizedMeta.map((m) => m.authUsername),
      emails: normalizedMeta.map((m) => m.authEmail),
    });

    const userById = new Map<string, AuthUserRow>();
    const userByUsername = new Map<string, AuthUserRow>();
    const userByEmail = new Map<string, AuthUserRow>();
    const indexUser = (u: AuthUserRow) => {
      userById.set(u.id, u);
      if (u.username) userByUsername.set(u.username.toLowerCase(), u);
      userByEmail.set(u.email.toLowerCase(), u);
    };
    for (const u of existingUsers) indexUser(u);

    const existingUserIds = Array.from(userById.keys());
    const existingCreds =
      existingUserIds.length > 0
        ? await queryInChunks(existingUserIds, (chunk) =>
            db
              .select()
              .from(account)
              .where(and(eq(account.providerId, "credential"), inArray(account.userId, chunk))),
          )
        : [];

    const credByUserId = new Map<string, AuthAccountRow>();
    for (const cRow of existingCreds) credByUserId.set(cRow.userId, cRow);

    // 3. Plan all user/account/student writes in memory (0ms PBKDF2 when precomputedHashes provided).
    let provisioned = 0;
    let alreadyProvisioned = 0;
    let skipped = 0;
    let studentHashIdx = 0;

    const userStmts: BatchItem<"sqlite">[] = [];
    const accountStmts: BatchItem<"sqlite">[] = [];
    const studentStmts: BatchItem<"sqlite">[] = [];
    const forceResetUserIds: string[] = [];

    const resolveRoleHash = async (role: "student" | "admin" | "scorer"): Promise<string | null> => {
      if (role === "admin") {
        if (adminHash) return adminHash;
        return adminPwd ? hashPassword(adminPwd) : null;
      }
      if (role === "scorer") {
        if (scorerHash) return scorerHash;
        return scorerPwd ? hashPassword(scorerPwd) : null;
      }
      if (studentHashIdx < studentHashes.length) {
        return studentHashes[studentHashIdx++];
      }
      return studentPwd ? hashPassword(studentPwd) : null;
    };

    for (const { row, authUsername, displayUsername, authEmail } of normalizedMeta) {
      const existingUser =
        (row.authUserId ? userById.get(row.authUserId) : undefined) ??
        userByUsername.get(authUsername) ??
        userByEmail.get(authEmail) ??
        null;

      let authUserId: string;

      if (!existingUser) {
        const hashedPassword = await resolveRoleHash(row.role);
        if (!hashedPassword) {
          skipped++;
          continue;
        }
        authUserId = newId();
        userStmts.push(
          db.insert(user).values({
            id: authUserId,
            name: row.name,
            email: authEmail,
            emailVerified: true,
            username: authUsername,
            displayUsername,
            role: row.role,
            createdAt: nowDate,
            updatedAt: nowDate,
          }),
        );
        accountStmts.push(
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
        );
        indexUser({
          id: authUserId,
          name: row.name,
          email: authEmail,
          emailVerified: true,
          image: null,
          createdAt: nowDate,
          updatedAt: nowDate,
          username: authUsername,
          displayUsername,
          role: row.role,
        });
        provisioned++;
      } else {
        authUserId = existingUser.id;
        const existingCred = credByUserId.get(existingUser.id) ?? null;

        userStmts.push(
          db
            .update(user)
            .set({
              name: row.name,
              username: existingUser.username ?? authUsername,
              displayUsername: existingUser.displayUsername ?? displayUsername,
              role: row.role,
              updatedAt: nowDate,
            })
            .where(eq(user.id, existingUser.id)),
        );

        if (!existingCred || forceReset || !existingCred.password) {
          const hashedPassword = await resolveRoleHash(row.role);
          if (!hashedPassword) {
            skipped++;
            continue;
          }
          accountStmts.push(
            existingCred
              ? db
                  .update(account)
                  .set({ password: hashedPassword, updatedAt: nowDate })
                  .where(eq(account.id, existingCred.id))
              : db
                  .insert(account)
                  .values({
                    id: newId(),
                    accountId: existingUser.id,
                    providerId: "credential",
                    userId: existingUser.id,
                    password: hashedPassword,
                    createdAt: nowDate,
                    updatedAt: nowDate,
                  })
                  .onConflictDoUpdate({
                    target: [account.providerId, account.accountId],
                    set: {
                      userId: existingUser.id,
                      password: hashedPassword,
                      updatedAt: nowDate,
                    },
                  }),
          );
          if (forceReset) {
            forceResetUserIds.push(existingUser.id);
          }
          if (!existingCred) provisioned++;
          else alreadyProvisioned++;
        } else {
          alreadyProvisioned++;
        }
      }

      studentStmts.push(
        db
          .update(students)
          .set({
            authUserId,
            // Preserve claimedAt (remains null until student actually signs in via /api/me).
            ...(row.role === "student" ? { mustChangePassword: 1 } : {}),
            updatedAt: now,
          })
          .where(eq(students.id, row.id)),
      );
    }

    const revokeStmts: BatchItem<"sqlite">[] = [];
    for (let i = 0; i < forceResetUserIds.length; i += 80) {
      revokeStmts.push(
        db.delete(session).where(inArray(session.userId, forceResetUserIds.slice(i, i + 80))),
      );
    }

    // 4. Commit all batch writes in ONE D1 batch call.
    await commitOrderedAuthWrites(db, userStmts, [
      ...accountStmts,
      ...studentStmts,
      ...revokeStmts,
    ]);

    const lastId = batch[batch.length - 1].id;
    const [remainingRow, totalRow] = await Promise.all([
      forceReset
        ? batch.length < limit
          ? Promise.resolve([{ n: 0 }])
          : db
              .select({ n: count() })
              .from(students)
              .where(and(inArray(students.role, eligibleRoles), gt(students.id, lastId)))
        : db
            .select({ n: count() })
            .from(students)
            .where(and(isNull(students.authUserId), inArray(students.role, eligibleRoles))),
      db.select({ n: count() }).from(students),
    ]);

    const remaining = Number(remainingRow[0]?.n ?? 0);
    const nextCursor = remaining > 0 ? lastId : null;

    return c.json({
      processed: batch.length,
      provisioned,
      alreadyProvisioned,
      skipped,
      remaining,
      totalStudents: Number(totalRow[0]?.n ?? 0),
      nextCursor,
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

    const normalizedUsername = row.username.trim().toLowerCase();
    const displayUsername = (row.prn ?? row.username).trim();
    const email = row.email?.trim()
      ? normalizeEmail(row.email)
      : `${normalizedUsername}@students.mlcoe.local`;

    const [existingUser, hashedPassword] = await Promise.all([
      db
        .select()
        .from(user)
        .where(
          row.authUserId
            ? or(
                eq(user.id, row.authUserId),
                eq(user.username, normalizedUsername),
                eq(user.email, email),
              )
            : or(eq(user.username, normalizedUsername), eq(user.email, email)),
        )
        .limit(1)
        .then((rows) => rows[0] ?? null),
      hashPassword(tempPassword),
    ]);

    const authUserId = existingUser?.id ?? newId();
    const now = Date.now();
    const nowDate = new Date(now);

    const userWriteStmt = existingUser
      ? db
          .update(user)
          .set({
            name: row.name,
            username: existingUser.username ?? normalizedUsername,
            displayUsername: existingUser.displayUsername ?? displayUsername,
            role: row.role,
            updatedAt: nowDate,
          })
          .where(eq(user.id, authUserId))
      : db.insert(user).values({
          id: authUserId,
          name: row.name,
          email,
          emailVerified: true,
          username: normalizedUsername,
          displayUsername,
          role: row.role,
          createdAt: nowDate,
          updatedAt: nowDate,
        });

    // ONE atomic D1 batch: upsert user + credential hash + revoke all sessions + set mustChangePassword = 1.
    await db.batch([
      userWriteStmt,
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
      db.delete(session).where(eq(session.userId, authUserId)),
      db
        .update(students)
        .set({
          authUserId,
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
