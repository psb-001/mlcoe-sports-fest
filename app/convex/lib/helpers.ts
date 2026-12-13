import { ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type Ctx = QueryCtx | MutationCtx;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function deriveInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The signed-in user's app profile, or null when not signed in. */
export async function getOptionalUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) return null;
  return await ctx.db.get("users", userId);
}

/**
 * Require a signed-in, organisers-registered user. Self-created accounts
 * (placeholder rows with `isRegistered: false`) are rejected everywhere
 * until `users.claimMyProfile` matches them to a seeded registration.
 */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getOptionalUser(ctx);
  if (user === null) throw new ConvexError("Not signed in");
  if (!user.isRegistered) {
    throw new ConvexError(
      "This account is not registered by the organisers. Contact the fest desk.",
    );
  }
  return user;
}

/** Students must change their seeded temporary password before fest writes. */
export function requirePasswordChanged(user: Doc<"users">): void {
  if (user.mustChangePassword) {
    throw new ConvexError("Change your temporary password first");
  }
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Admins only");
  return user;
}

/** Privacy-safe profile shape: no email, no phone. */
export function publicSummary(user: Doc<"users">) {
  return {
    _id: user._id,
    name: user.name,
    initials: user.initials,
    branch: user.branch,
    year: user.year,
    roll: user.roll,
  };
}

export async function getFormatByCode(
  ctx: Ctx,
  code: string,
): Promise<Doc<"sportFormats"> | null> {
  return await ctx.db
    .query("sportFormats")
    .withIndex("by_code", (q) => q.eq("code", code))
    .unique();
}

export async function getTeamMembers(
  ctx: Ctx,
  teamId: Id<"teams">,
): Promise<Doc<"teamMembers">[]> {
  return await ctx.db
    .query("teamMembers")
    .withIndex("by_team_user", (q) => q.eq("teamId", teamId))
    .collect();
}

export async function isTeamMember(
  ctx: Ctx,
  teamId: Id<"teams">,
  userId: Id<"users">,
): Promise<Doc<"teamMembers"> | null> {
  return await ctx.db
    .query("teamMembers")
    .withIndex("by_team_user", (q) => q.eq("teamId", teamId).eq("userId", userId))
    .unique();
}

export async function latestRequestFor(
  ctx: Ctx,
  teamId: Id<"teams">,
  studentId: Id<"users">,
): Promise<Doc<"joinRequests"> | null> {
  const rows = await ctx.db
    .query("joinRequests")
    .withIndex("by_team_student", (q) =>
      q.eq("teamId", teamId).eq("studentId", studentId),
    )
    .collect();
  rows.sort((a, b) => b._creationTime - a._creationTime);
  return rows[0] ?? null;
}

export type TeamRelation = "captain" | "member" | "pending" | "declined" | "none";

export async function teamRelation(
  ctx: Ctx,
  team: Doc<"teams">,
  viewer: Doc<"users">,
): Promise<TeamRelation> {
  if (team.captainId === viewer._id) return "captain";
  if ((await isTeamMember(ctx, team._id, viewer._id)) !== null) return "member";
  const req = await latestRequestFor(ctx, team._id, viewer._id);
  if (req?.status === "pending") return "pending";
  if (req?.status === "declined") return "declined";
  return "none";
}

/**
 * Enrich a team document with format, captain, counts and viewer relation.
 * Phone is only ever included when `includeCaptainPhone` is set (admin
 * views); the captain's own phone also surfaces via the roster/inbox
 * queries, which gate on captain/admin.
 */
export async function enrichTeam(
  ctx: Ctx,
  team: Doc<"teams">,
  viewer: Doc<"users">,
  opts: { includeCaptainPhone?: boolean; formatCache?: Map<string, Doc<"sportFormats"> | null> } = {},
) {
  const cache = opts.formatCache;
  let format = cache?.get(team.formatCode) ?? null;
  if (!cache || !cache.has(team.formatCode)) {
    format = await getFormatByCode(ctx, team.formatCode);
    cache?.set(team.formatCode, format);
  }

  const captain = await ctx.db.get("users", team.captainId);
  const members = await getTeamMembers(ctx, team._id);
  const squadSize = format?.squadSize ?? 0;
  const memberCount = members.length;
  const isFull = team.status === "full" || (squadSize > 0 && memberCount >= squadSize);

  const preview: Doc<"users">[] = [];
  for (const m of members.slice(0, 3)) {
    const u = await ctx.db.get("users", m.userId);
    if (u) preview.push(u);
  }

  const relation = await teamRelation(ctx, team, viewer);
  const canSeePending = viewer.role === "admin" || relation === "captain";
  let pendingCount = 0;
  if (canSeePending) {
    const reqs = await ctx.db
      .query("joinRequests")
      .withIndex("by_team", (q) => q.eq("teamId", team._id))
      .collect();
    pendingCount = reqs.filter((r) => r.status === "pending").length;
  }

  return {
    _id: team._id,
    name: team.name,
    branch: team.branch,
    formatCode: team.formatCode,
    sport: team.sport,
    formatLabel: format?.label ?? team.formatCode,
    squadSize,
    kind: format?.kind ?? "team",
    status: team.status,
    note: team.note ?? null,
    captain: captain ? publicSummary(captain) : null,
    captainPhone: opts.includeCaptainPhone ? (captain?.phone ?? null) : null,
    memberCount,
    slotsLeft: Math.max(0, squadSize - memberCount),
    isFull,
    preview: preview.map(publicSummary),
    pendingCount,
    myRelation: relation,
  };
}

export type EnrichedTeam = Awaited<ReturnType<typeof enrichTeam>>;

/** Roster rows with phone only when the viewer may see it (captain/admin). */
export async function enrichedRoster(
  ctx: Ctx,
  team: Doc<"teams">,
  canSeePhone: boolean,
) {
  const members = await getTeamMembers(ctx, team._id);
  members.sort((a, b) => a._creationTime - b._creationTime);
  const roster = [];
  for (const m of members) {
    const u = await ctx.db.get("users", m.userId);
    if (!u) continue;
    roster.push({
      ...publicSummary(u),
      isCaptain: m.isCaptain || team.captainId === u._id,
      phone: canSeePhone ? (u.phone ?? null) : null,
    });
  }
  return roster;
}

/** Fixtures involving a team, newest first. */
export async function fixturesForTeam(ctx: Ctx, teamId: Id<"teams">) {
  const [asA, asB] = await Promise.all([
    ctx.db.query("fixtures").withIndex("by_team_a", (q) => q.eq("teamAId", teamId)).collect(),
    ctx.db.query("fixtures").withIndex("by_team_b", (q) => q.eq("teamBId", teamId)).collect(),
  ]);
  const byId = new Map<string, Doc<"fixtures">>();
  for (const f of [...asA, ...asB]) byId.set(f._id, f);
  return [...byId.values()].sort((a, b) => b._creationTime - a._creationTime);
}

export async function fixtureWithNames(ctx: Ctx, f: Doc<"fixtures">) {
  const [a, b] = await Promise.all([
    ctx.db.get("teams", f.teamAId),
    ctx.db.get("teams", f.teamBId),
  ]);
  return {
    _id: f._id,
    sport: f.sport,
    formatCode: f.formatCode,
    stage: f.stage,
    date: f.date,
    venue: f.venue,
    status: f.status,
    scoreA: f.scoreA,
    scoreB: f.scoreB,
    teamAId: f.teamAId,
    teamBId: f.teamBId,
    teamAName: a?.name ?? "TBD",
    teamBName: b?.name ?? "TBD",
  };
}
