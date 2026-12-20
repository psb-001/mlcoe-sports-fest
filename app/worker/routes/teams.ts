import { type SQL, and, asc, count, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { joinRequests, sportFormats, teamMembers, teams } from "../db";
import { fail, isForeignKeyViolation, isUniqueViolation, newId } from "../lib";
import {
  type AppEnv,
  rateLimitByUser,
  requireAdmin,
  requireAuth,
  validateJson,
  validateQuery,
} from "../middleware/auth";
import {
  enrichTeam,
  enrichTeamsBatch,
  getEnrichedRoster,
  getFormat,
  getJoinRequestsForTeam,
  getTeamById,
  isTeamMember,
  teamIsFull,
} from "../services/teams";

export const teamsRoutes = new Hono<AppEnv>();

const createTeamSchema = z.object({
  name: z
    .string({ error: "Team name must be 2–60 characters" })
    .trim()
    .min(2, "Team name must be 2–60 characters")
    .max(60, "Team name must be 2–60 characters"),
  formatCode: z
    .string({ error: "Unknown sport format" })
    .trim()
    .min(1, "Unknown sport format")
    .max(64, "Unknown sport format"),
  note: z.string().trim().max(500, "Note must be at most 500 characters").optional(),
});

const decideRequestSchema = z.object({
  decision: z.enum(["approved", "declined"], {
    error: "Invalid decision",
  }),
});

const teamFeedQuerySchema = z.object({
  sport: z.string().trim().max(64, "Invalid sport filter").optional(),
  status: z.enum(["all", "forming", "full", "closed"]).optional(),
  search: z.string().trim().max(80, "Search query is too long").optional(),
});

const adminTeamsQuerySchema = z.object({
  sport: z.string().trim().max(64, "Invalid sport filter").optional(),
  status: z.enum(["all", "forming", "full", "closed"]).optional(),
  search: z.string().trim().max(80, "Search query is too long").optional(),
});

teamsRoutes.post(
  "/teams",
  requireAuth({ passwordChanged: true }),
  rateLimitByUser("WRITE_LIMITER"),
  validateJson(createTeamSchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    if (viewer.role !== "student") {
      fail(
        400,
        viewer.role === "admin"
          ? "Admins manage the fest from the admin portal"
          : "Only students can create teams",
      );
    }

    const body = c.req.valid("json");
    const format = await getFormat(db, body.formatCode);
    if (!format) fail(400, "Unknown sport format");

    if (format.squadSize === 1) {
      const existingSolo = await db
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.captainId, viewer.id), eq(teams.formatCode, format.code)))
        .limit(1)
        .then((rows) => rows[0] ?? null);
      if (existingSolo) {
        fail(409, "You already registered for this individual event.");
      }
    }

    const note = body.note ? body.note.slice(0, 500) : null;
    const teamId = newId();
    const now = Date.now();

    try {
      await db.batch([
        db.insert(teams).values({
          id: teamId,
          name: body.name,
          formatCode: format.code,
          sport: format.sport,
          branch: viewer.branch,
          captainId: viewer.id,
          status: format.squadSize === 1 ? "full" : "forming",
          note,
          createdAt: now,
          updatedAt: now,
        }),
        db.insert(teamMembers).values({
          teamId,
          userId: viewer.id,
          isCaptain: 1,
          createdAt: now,
        }),
      ]);
    } catch (e) {
      if (isUniqueViolation(e)) {
        fail(409, "You already created a team with this name in this event.");
      }
      throw e;
    }

    return c.json({ teamId });
  },
);

teamsRoutes.get(
  "/teams/feed",
  requireAuth({ passwordChanged: true }),
  validateQuery(teamFeedQuerySchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const query = c.req.valid("query");
    const sport = query.sport || undefined;
    const status = query.status && query.status !== "all" ? query.status : undefined;
    const search = (query.search ?? "").toLowerCase();

    const conditions: SQL[] = [];
    if (viewer.role !== "admin") {
      conditions.push(eq(teams.branch, viewer.branch));
    }
    if (sport) {
      conditions.push(eq(teams.sport, sport));
    }
    if (status) {
      conditions.push(eq(teams.status, status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const hasSubFilter = Boolean(sport || status);

    const [teamRows, totalBranchCount] = await Promise.all([
      whereClause
        ? db.select().from(teams).where(whereClause).orderBy(asc(teams.createdAt))
        : db.select().from(teams).orderBy(asc(teams.createdAt)),
      hasSubFilter
        ? (viewer.role === "admin"
            ? db.select({ n: count() }).from(teams)
            : db.select({ n: count() }).from(teams).where(eq(teams.branch, viewer.branch))
          ).then((rows) => Number(rows[0]?.n ?? 0))
        : Promise.resolve<number | null>(null),
    ]);

    const totalBranchTeams = totalBranchCount ?? teamRows.length;
    let enriched = await enrichTeamsBatch(db, teamRows, viewer);

    if (search) {
      enriched = enriched.filter(
        (t) =>
          t.name.toLowerCase().includes(search) ||
          (t.captain?.name.toLowerCase().includes(search) ?? false),
      );
    }
    enriched.sort((a, b) => Number(a.isFull) - Number(b.isFull));

    return c.json({ teams: enriched, totalBranchTeams });
  },
);

teamsRoutes.get("/teams/mine", requireAuth({ passwordChanged: true }), async (c) => {
  const db = c.get("db");
  const viewer = c.get("student");

  const joinedRows = await db
    .select({
      team: teams,
      isCaptain: teamMembers.isCaptain,
    })
    .from(teamMembers)
    .innerJoin(teams, eq(teams.id, teamMembers.teamId))
    .where(eq(teamMembers.userId, viewer.id));

  const enrichedList = await enrichTeamsBatch(
    db,
    joinedRows.map((r) => r.team),
    viewer,
  );

  const out = enrichedList.map((enriched, i) => ({
    ...enriched,
    myRole: joinedRows[i].isCaptain === 1 ? ("captain" as const) : ("member" as const),
  }));
  out.sort((a, b) => a.name.localeCompare(b.name));

  return c.json(out);
});

teamsRoutes.get(
  "/teams/admin",
  requireAuth({ passwordChanged: true }),
  requireAdmin,
  validateQuery(adminTeamsQuerySchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const query = c.req.valid("query");
    const sport = query.sport || undefined;
    const status = query.status && query.status !== "all" ? query.status : undefined;
    const search = (query.search ?? "").toLowerCase();

    const conditions: SQL[] = [];
    if (sport) conditions.push(eq(teams.sport, sport));
    if (status) conditions.push(eq(teams.status, status));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [teamRows, totalSportCount] = await Promise.all([
      whereClause
        ? db.select().from(teams).where(whereClause).orderBy(asc(teams.createdAt))
        : db.select().from(teams).orderBy(asc(teams.createdAt)),
      status
        ? (sport
            ? db.select({ n: count() }).from(teams).where(eq(teams.sport, sport))
            : db.select({ n: count() }).from(teams)
          ).then((rows) => Number(rows[0]?.n ?? 0))
        : Promise.resolve<number | null>(null),
    ]);

    const totalTeams = totalSportCount ?? teamRows.length;
    let enriched = await enrichTeamsBatch(db, teamRows, viewer, { includeCaptainPhone: true });

    if (search) {
      enriched = enriched.filter((t) =>
        `${t.name} ${t.captain?.name ?? ""} ${t.branch}`.toLowerCase().includes(search),
      );
    }
    enriched.sort((a, b) => {
      const fa = a.squadSize > 0 ? a.memberCount / a.squadSize : 0;
      const fb = b.squadSize > 0 ? b.memberCount / b.squadSize : 0;
      if (fb !== fa) return fb - fa;
      if (b.memberCount !== a.memberCount) return b.memberCount - a.memberCount;
      return a.name.localeCompare(b.name);
    });

    return c.json({ teams: enriched, totalTeams });
  },
);

teamsRoutes.get(
  "/teams/:teamId/admin-team",
  requireAuth({ passwordChanged: true }),
  requireAdmin,
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");

    const team = await getTeamById(db, teamId);
    if (!team) fail(404, "Team not found");

    const [enriched, roster, allRequests] = await Promise.all([
      enrichTeam(db, team, viewer, { includeCaptainPhone: true }),
      getEnrichedRoster(db, team, true),
      getJoinRequestsForTeam(db, teamId),
    ]);

    const pendingRequests = allRequests.filter((r) => r.status === "pending");
    const decidedCount = allRequests.length - pendingRequests.length;

    return c.json({
      team: enriched,
      roster,
      pendingRequests,
      decidedCount,
    });
  },
);

teamsRoutes.post(
  "/teams/:teamId/join-requests",
  requireAuth({ passwordChanged: true }),
  rateLimitByUser("WRITE_LIMITER"),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");

    if (viewer.role !== "student") {
      fail(
        400,
        viewer.role === "admin" ? "Admins don't join teams" : "Only students can join teams",
      );
    }
    const team = await getTeamById(db, teamId);
    if (!team) fail(404, "Team not found");
    if (team.branch !== viewer.branch) fail(400, "You can only join teams from your branch");
    if (team.captainId === viewer.id) fail(400, "You're already the captain of this team");
    if (await isTeamMember(db, teamId, viewer.id)) fail(400, "You're already on this team");

    const latest = await db
      .select({ status: joinRequests.status })
      .from(joinRequests)
      .where(and(eq(joinRequests.teamId, teamId), eq(joinRequests.studentId, viewer.id)))
      .orderBy(desc(joinRequests.createdAt))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    if (latest?.status === "pending") fail(400, "Request already sent");
    if (latest?.status === "approved") fail(400, "You're already on this team");
    if (await teamIsFull(db, team)) fail(400, "This team is full");

    const requestId = newId();
    const now = Date.now();
    try {
      await db.insert(joinRequests).values({
        id: requestId,
        teamId,
        studentId: viewer.id,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
    } catch (e) {
      if (isForeignKeyViolation(e)) fail(404, "Team not found");
      // Migration 0002 partial unique index prevents concurrent duplicate pending requests.
      if (isUniqueViolation(e)) fail(409, "You already have a pending request for this team");
      throw e;
    }

    return c.json({ requestId });
  },
);

teamsRoutes.get(
  "/teams/:teamId/join-requests",
  requireAuth({ passwordChanged: true }),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");

    const team = await getTeamById(db, teamId);
    if (!team) fail(404, "Team not found");
    if (viewer.role !== "admin" && team.captainId !== viewer.id) {
      fail(403, "Only the team captain can see these requests");
    }

    const rows = await getJoinRequestsForTeam(db, teamId, { includeTeamId: true });
    return c.json(rows);
  },
);

teamsRoutes.post(
  "/teams/:teamId/members/:userId/kick",
  requireAuth({ passwordChanged: true }),
  rateLimitByUser("WRITE_LIMITER"),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");
    const userId = c.req.param("userId");

    const team = await getTeamById(db, teamId);
    if (!team) fail(404, "Team not found");
    if (team.captainId !== viewer.id) fail(403, "Only the team captain can remove players");
    if (userId === team.captainId) {
      fail(400, "The captain can't be removed — delete the team instead");
    }
    if (!(await isTeamMember(db, teamId, userId))) {
      fail(404, "That player is not on this team");
    }

    const now = Date.now();
    await db.batch([
      db
        .delete(teamMembers)
        .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId))),
      db
        .update(joinRequests)
        .set({ status: "declined", updatedAt: now })
        .where(
          and(
            eq(joinRequests.teamId, teamId),
            eq(joinRequests.studentId, userId),
            eq(joinRequests.status, "approved"),
          ),
        ),
      db
        .update(teams)
        .set({ status: "forming", updatedAt: now })
        .where(
          and(
            eq(teams.id, teamId),
            eq(teams.status, "full"),
            sql`(SELECT COUNT(*) FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${teams.id}) < (SELECT ${sportFormats.squadSize} FROM ${sportFormats} WHERE ${sportFormats.code} = ${teams.formatCode})`,
          ),
        ),
    ]);

    return c.json({ ok: true });
  },
);

teamsRoutes.get("/teams/:teamId", requireAuth({ passwordChanged: true }), async (c) => {
  const db = c.get("db");
  const viewer = c.get("student");
  const teamId = c.req.param("teamId");

  const team = await getTeamById(db, teamId);
  if (!team) fail(404, "Team not found");
  if (viewer.role !== "admin" && team.branch !== viewer.branch) fail(404, "Team not found");

  const canSeePhone = viewer.role === "admin" || team.captainId === viewer.id;
  const [enriched, roster] = await Promise.all([
    enrichTeam(db, team, viewer),
    getEnrichedRoster(db, team, canSeePhone),
  ]);

  return c.json({ team: enriched, roster });
});

teamsRoutes.delete(
  "/teams/:teamId",
  requireAuth({ passwordChanged: true }),
  rateLimitByUser("WRITE_LIMITER"),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");

    const team = await getTeamById(db, teamId);
    if (!team) fail(404, "Team not found");
    if (team.captainId !== viewer.id) fail(403, "Only the team captain can delete this team");

    await db.batch([
      db.delete(joinRequests).where(eq(joinRequests.teamId, teamId)),
      db.delete(teamMembers).where(eq(teamMembers.teamId, teamId)),
      db.delete(teams).where(eq(teams.id, teamId)),
    ]);

    return c.json({ ok: true });
  },
);

teamsRoutes.post(
  "/join-requests/:requestId/decide",
  requireAuth({ passwordChanged: true }),
  rateLimitByUser("WRITE_LIMITER"),
  validateJson(decideRequestSchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const requestId = c.req.param("requestId");
    const { decision } = c.req.valid("json");

    const reqRow = await db
      .select()
      .from(joinRequests)
      .where(eq(joinRequests.id, requestId))
      .limit(1)
      .then((rows) => rows[0] ?? null);
    if (!reqRow) fail(404, "Request not found");

    const team = await getTeamById(db, reqRow.teamId);
    if (!team) fail(404, "Team not found");
    if (team.captainId !== viewer.id) fail(403, "Only the team captain can decide requests");
    if (reqRow.status !== "pending") fail(409, "This request has already been decided");

    const now = Date.now();
    if (decision === "declined") {
      const updated = await db
        .update(joinRequests)
        .set({ status: "declined", updatedAt: now })
        .where(and(eq(joinRequests.id, requestId), eq(joinRequests.status, "pending")))
        .returning({ id: joinRequests.id });
      if (updated.length !== 1) fail(409, "This request has already been decided");
      return c.json({ ok: true });
    }

    if (await isTeamMember(db, team.id, reqRow.studentId)) {
      fail(409, "Student is already on the team");
    }

    // Approved: ONE single atomic Drizzle D1 batch — zero split transactions, zero compensating rollbacks.
    // 1) Conditionally insert team member only when request is pending, team is forming, and capacity allows.
    // 2) Flip join_requests.status to 'approved' ONLY IF the member is now on the team (returning id).
    // 3) Flip teams.status to 'full' when member count reaches squad_size.
    const [, approvedRows] = await db.batch([
      db.insert(teamMembers).select((qb) =>
        qb
          .select({
            teamId: joinRequests.teamId,
            userId: joinRequests.studentId,
            isCaptain: sql<number>`0`.as("is_captain"),
            createdAt: sql<number>`${now}`.as("created_at"),
          })
          .from(joinRequests)
          .innerJoin(teams, eq(teams.id, joinRequests.teamId))
          .innerJoin(sportFormats, eq(sportFormats.code, teams.formatCode))
          .where(
            and(
              eq(joinRequests.id, requestId),
              eq(joinRequests.status, "pending"),
              eq(teams.id, team.id),
              eq(teams.status, "forming"),
              sql`NOT EXISTS (SELECT 1 FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${team.id} AND ${teamMembers.userId} = ${reqRow.studentId})`,
              sql`(SELECT COUNT(*) FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${team.id}) < ${sportFormats.squadSize}`,
            ),
          ),
      ),
      db
        .update(joinRequests)
        .set({ status: "approved", updatedAt: now })
        .where(
          and(
            eq(joinRequests.id, requestId),
            eq(joinRequests.status, "pending"),
            sql`EXISTS (SELECT 1 FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${team.id} AND ${teamMembers.userId} = ${reqRow.studentId})`,
          ),
        )
        .returning({ id: joinRequests.id }),
      db
        .update(teams)
        .set({ status: "full", updatedAt: now })
        .where(
          and(
            eq(teams.id, team.id),
            eq(teams.status, "forming"),
            sql`(SELECT COUNT(*) FROM ${teamMembers} WHERE ${teamMembers.teamId} = ${teams.id}) >= (SELECT ${sportFormats.squadSize} FROM ${sportFormats} WHERE ${sportFormats.code} = ${teams.formatCode})`,
          ),
        ),
    ]);

    if (approvedRows.length !== 1) {
      const currentTeam = await getTeamById(db, team.id);
      if (!currentTeam) fail(404, "Team not found");
      fail(409, "Squad is already full or this request was already decided");
    }

    return c.json({ ok: true });
  },
);
