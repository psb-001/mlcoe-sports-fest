import { and, asc, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { joinRequests, teamMembers, teams } from "../db";
import { fail, isUniqueViolation, newId } from "../lib";
import { type AppEnv, requireAdmin, requireAuth, validateJson } from "../middleware/auth";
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
  formatCode: z.string({ error: "Unknown sport format" }).trim().min(1, "Unknown sport format"),
  note: z.string().optional(),
});

const decideRequestSchema = z.object({
  decision: z.enum(["approved", "declined"], {
    error: "Invalid decision",
  }),
});

teamsRoutes.post(
  "/teams",
  requireAuth({ passwordChanged: true }),
  validateJson(createTeamSchema),
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    if (viewer.role === "admin") {
      fail(400, "Admins manage the fest from the admin portal");
    }

    const body = c.req.valid("json");
    const format = await getFormat(db, body.formatCode);
    if (!format) fail(400, "Unknown sport format");

    const note = body.note?.trim() ? body.note.trim().slice(0, 500) : null;
    const teamId = newId();
    const now = Date.now();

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

    return c.json({ teamId });
  },
);

teamsRoutes.get("/teams/feed", requireAuth({ passwordChanged: true }), async (c) => {
  const db = c.get("db");
  const viewer = c.get("student");
  const sport = c.req.query("sport") || undefined;
  const search = (c.req.query("search") ?? "").trim().toLowerCase();

  const teamRows =
    viewer.role === "admin"
      ? await db.select().from(teams).orderBy(asc(teams.createdAt))
      : await db
          .select()
          .from(teams)
          .where(eq(teams.branch, viewer.branch))
          .orderBy(asc(teams.createdAt));

  const totalBranchTeams = teamRows.length;
  let enriched = await enrichTeamsBatch(db, teamRows, viewer);

  if (sport) {
    enriched = enriched.filter((t) => t.sport === sport);
  }
  if (search) {
    enriched = enriched.filter(
      (t) =>
        t.name.toLowerCase().includes(search) ||
        (t.captain?.name.toLowerCase().includes(search) ?? false),
    );
  }
  enriched.sort((a, b) => Number(a.isFull) - Number(b.isFull));

  return c.json({ teams: enriched, totalBranchTeams });
});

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

teamsRoutes.get("/teams/admin", requireAuth({ passwordChanged: true }), requireAdmin, async (c) => {
  const db = c.get("db");
  const viewer = c.get("student");
  const sport = c.req.query("sport") || undefined;
  const status = c.req.query("status") || "all";
  const search = (c.req.query("search") ?? "").trim().toLowerCase();

  const teamRows = await db.select().from(teams).orderBy(asc(teams.createdAt));
  let enriched = await enrichTeamsBatch(db, teamRows, viewer, { includeCaptainPhone: true });

  if (sport) {
    enriched = enriched.filter((t) => t.sport === sport);
  }
  const totalTeams = enriched.length;
  if (status === "full") {
    enriched = enriched.filter((t) => t.isFull);
  } else if (status === "forming") {
    enriched = enriched.filter((t) => !t.isFull);
  }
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
});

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
  async (c) => {
    const db = c.get("db");
    const viewer = c.get("student");
    const teamId = c.req.param("teamId");

    if (viewer.role === "admin") fail(400, "Admins don't join teams");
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
      // Migration 0002 partial unique index prevents concurrent duplicate pending requests.
      if (isUniqueViolation(e)) fail(400, "Request already sent");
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
        .where(and(eq(teams.id, teamId), eq(teams.status, "full"))),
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

teamsRoutes.delete("/teams/:teamId", requireAuth({ passwordChanged: true }), async (c) => {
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
});

teamsRoutes.post(
  "/join-requests/:requestId/decide",
  requireAuth({ passwordChanged: true }),
  validateJson(decideRequestSchema),
  async (c) => {
    const db = c.get("db");
    const d1 = c.env.DB;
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
    if (reqRow.status !== "pending") fail(400, "This request has already been decided");

    const now = Date.now();
    if (decision === "declined") {
      const res = await d1
        .prepare(
          `UPDATE join_requests SET status = 'declined', updated_at = ? WHERE id = ? AND status = 'pending'`,
        )
        .bind(now, requestId)
        .run();
      if (res.meta.changes !== 1) fail(409, "This request has already been decided");
      return c.json({ ok: true });
    }

    // Approved: fast-path friendly checks + race-safe conditional D1 writes.
    if (await teamIsFull(db, team)) fail(400, "Squad is already full");
    if (await isTeamMember(db, team.id, reqRow.studentId)) {
      fail(400, "Student is already on the team");
    }

    const decided = await d1
      .prepare(
        `UPDATE join_requests SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'pending'`,
      )
      .bind(now, requestId)
      .run();
    if (decided.meta.changes !== 1) fail(409, "This request has already been decided");

    // Conditional insert inside D1 batch guarantees squad_size is never exceeded under concurrency.
    const results = await d1.batch([
      d1
        .prepare(
          `INSERT INTO team_members (team_id, user_id, is_captain, created_at)
           SELECT ?, ?, 0, ?
           WHERE NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?)
             AND (SELECT COUNT(*) FROM team_members WHERE team_id = ?) <
                 (SELECT squad_size FROM sport_formats WHERE code = (SELECT format_code FROM teams WHERE id = ?))
             AND (SELECT status FROM teams WHERE id = ?) <> 'closed'`,
        )
        .bind(
          team.id,
          reqRow.studentId,
          now,
          team.id,
          reqRow.studentId,
          team.id,
          team.id,
          team.id,
        ),
      d1
        .prepare(
          `UPDATE teams SET status = 'full', updated_at = ?
           WHERE id = ? AND status = 'forming'
             AND (SELECT COUNT(*) FROM team_members WHERE team_id = teams.id) >=
                 (SELECT squad_size FROM sport_formats WHERE code = teams.format_code)`,
        )
        .bind(now, team.id),
    ]);

    if ((results[0]?.meta.changes ?? 0) !== 1) {
      // Lost a capacity/membership race after flipping status: best-effort compensating rollback.
      await d1
        .prepare(
          `UPDATE join_requests SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'approved'`,
        )
        .bind(Date.now(), requestId)
        .run()
        .catch(() => undefined);
      fail(400, "Squad is already full");
    }

    return c.json({ ok: true });
  },
);
