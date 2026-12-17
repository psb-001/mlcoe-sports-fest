import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { fixtureStatusValidator, stageValidator } from "./schema";

const fixtureArgs = {
  sport: v.string(),
  formatCode: v.string(),
  teamAId: v.string(), // D1 team id, stored opaquely
  teamBId: v.string(),
  teamAName: v.string(),
  teamBName: v.string(),
  stage: stageValidator,
  date: v.string(),
  venue: v.string(),
  status: fixtureStatusValidator,
  scoreA: v.string(),
  scoreB: v.string(),
};

type Ctx = QueryCtx | MutationCtx;
type FixtureArgs = {
  sport: string;
  formatCode: string;
  teamAId: string;
  teamBId: string;
  teamAName: string;
  teamBName: string;
  stage: "League" | "Qualifier" | "Semi-final" | "Final";
  date: string;
  venue: string;
  status: "scheduled" | "live" | "completed";
  scoreA: string;
  scoreB: string;
};

/**
 * Role comes ONLY from the top-level `role` claim of the Clerk "convex" JWT
 * template, which must be `"{{user.public_metadata.role}}"` (see the spec in
 * auth.config.ts). No metadata fallbacks: a nested/dotted claim shape could
 * only appear if the template mapped unsafe_metadata (user-editable), so
 * rejecting those shapes keeps writes fail-closed and the audit simple.
 * "admin" may manage fixtures; "scorer" may only update them (scores).
 */
async function getIdentityRole(ctx: Ctx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Not signed in");
  const role: unknown = identity.role;
  if (role !== "admin" && role !== "scorer") {
    throw new ConvexError("Admin or scorer role required");
  }
  return { identity, role };
}

async function requireAdmin(ctx: Ctx) {
  const { identity, role } = await getIdentityRole(ctx);
  if (role !== "admin") throw new ConvexError("Admin role required");
  return identity;
}

async function requireScorer(ctx: Ctx) {
  const { identity } = await getIdentityRole(ctx);
  return identity;
}

async function validateFixture(ctx: Ctx, args: FixtureArgs, excludeId?: string) {
  const teamAId = args.teamAId.trim();
  const teamBId = args.teamBId.trim();
  if (!args.sport.trim() || !args.formatCode.trim()) {
    throw new ConvexError("Sport and format are required");
  }
  if (!teamAId || !teamBId || !args.teamAName.trim() || !args.teamBName.trim()) {
    throw new ConvexError("Pick both teams for this fixture");
  }
  if (teamAId === teamBId) throw new ConvexError("Pick two different teams");
  const pair = new Set([teamAId, teamBId]);
  // Both teams in both positions: a reversed fixture (B vs A) is the same
  // pairing and must be caught too, not just identical A/B order.
  const candidates = [
    ...(await ctx.db.query("fixtures").withIndex("by_team_a", (q) => q.eq("teamAId", teamAId)).collect()),
    ...(await ctx.db.query("fixtures").withIndex("by_team_b", (q) => q.eq("teamBId", teamBId)).collect()),
    ...(await ctx.db.query("fixtures").withIndex("by_team_a", (q) => q.eq("teamAId", teamBId)).collect()),
    ...(await ctx.db.query("fixtures").withIndex("by_team_b", (q) => q.eq("teamBId", teamAId)).collect()),
  ];
  const seen = new Set<string>();
  for (const f of candidates) {
    if (f._id === excludeId || seen.has(f._id)) continue;
    seen.add(f._id);
    if (
      f.formatCode.trim() === args.formatCode.trim() &&
      f.stage === args.stage &&
      pair.has(f.teamAId.trim()) &&
      pair.has(f.teamBId.trim())
    ) {
      throw new ConvexError("This pairing already has a fixture at this stage");
    }
  }
}

function normalize(args: FixtureArgs) {
  const scheduled = args.status === "scheduled";
  return {
    sport: args.sport.trim().slice(0, 120),
    formatCode: args.formatCode.trim().slice(0, 120),
    teamAId: args.teamAId.trim(),
    teamBId: args.teamBId.trim(),
    teamAName: args.teamAName.trim().slice(0, 120),
    teamBName: args.teamBName.trim().slice(0, 120),
    stage: args.stage,
    date: args.date.trim().slice(0, 32),
    venue: args.venue.trim().slice(0, 120),
    status: args.status,
    scoreA: scheduled ? "" : args.scoreA.trim().slice(0, 32),
    scoreB: scheduled ? "" : args.scoreB.trim().slice(0, 32),
  };
}

/** Public live-score read (no auth). Newest first. Internal D1 team IDs
 * are stripped — public consumers only need names/scores/schedule. */
export const listPublicBySport = query({
  args: { sport: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("fixtures")
      .withIndex("by_sport", (q) => q.eq("sport", args.sport))
      .order("desc")
      .collect();
    return rows.map((f) => ({
      _id: f._id,
      _creationTime: f._creationTime,
      sport: f.sport,
      formatCode: f.formatCode,
      teamAName: f.teamAName,
      teamBName: f.teamBName,
      stage: f.stage,
      date: f.date,
      venue: f.venue,
      status: f.status,
      scoreA: f.scoreA,
      scoreB: f.scoreB,
    }));
  },
});

/** Admin read for the dashboard. */
export const listAdmin = query({
  args: { sport: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const q = args.sport
      ? ctx.db.query("fixtures").withIndex("by_sport", (q) => q.eq("sport", args.sport!))
      : ctx.db.query("fixtures");
    return await q.order("desc").collect();
  },
});

/** Fixtures involving one D1 team (admin team page). */
export const listByTeam = query({
  args: { teamId: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const [a, b] = await Promise.all([
      ctx.db.query("fixtures").withIndex("by_team_a", (q) => q.eq("teamAId", args.teamId)).collect(),
      ctx.db.query("fixtures").withIndex("by_team_b", (q) => q.eq("teamBId", args.teamId)).collect(),
    ]);
    const merged = new Map<string, (typeof a)[number]>();
    for (const f of [...a, ...b]) merged.set(f._id, f);
    return [...merged.values()].sort((x, y) => y._creationTime - x._creationTime);
  },
});

export const createFixture = mutation({
  args: fixtureArgs,
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await validateFixture(ctx, args);
    return await ctx.db.insert("fixtures", normalize(args));
  },
});

export const updateFixture = mutation({
  args: { fixtureId: v.id("fixtures"), ...fixtureArgs },
  handler: async (ctx, args) => {
    await requireScorer(ctx);
    const { fixtureId, ...rest } = args;
    const existing = await ctx.db.get(fixtureId);
    if (!existing) throw new ConvexError("Fixture not found");
    await validateFixture(ctx, rest, fixtureId);
    await ctx.db.patch(fixtureId, normalize(rest));
    return null;
  },
});

export const deleteFixture = mutation({
  args: { fixtureId: v.id("fixtures") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const existing = await ctx.db.get(args.fixtureId);
    if (!existing) throw new ConvexError("Fixture not found");
    await ctx.db.delete(args.fixtureId);
    return null;
  },
});
