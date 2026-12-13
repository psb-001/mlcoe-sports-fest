import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  fixtureWithNames,
  getFormatByCode,
  requireAdmin,
  requirePasswordChanged,
} from "./lib/helpers";

const stageValidator = v.union(
  v.literal("League"),
  v.literal("Qualifier"),
  v.literal("Semi-final"),
  v.literal("Final"),
);
const statusValidator = v.union(
  v.literal("scheduled"),
  v.literal("live"),
  v.literal("completed"),
);

const fixtureArgs = {
  sport: v.string(),
  formatCode: v.string(),
  teamAId: v.id("teams"),
  teamBId: v.id("teams"),
  stage: stageValidator,
  date: v.string(),
  venue: v.string(),
  status: statusValidator,
  scoreA: v.string(),
  scoreB: v.string(),
};

type FixtureArgs = {
  sport: string;
  formatCode: string;
  teamAId: Id<"teams">;
  teamBId: Id<"teams">;
  stage: Doc<"fixtures">["stage"];
  date: string;
  venue: string;
  status: Doc<"fixtures">["status"];
  scoreA: string;
  scoreB: string;
};

async function validateFixture(
  ctx: Parameters<typeof getFormatByCode>[0],
  args: FixtureArgs,
  excludeId?: Id<"fixtures">,
) {
  const format = await getFormatByCode(ctx, args.formatCode);
  if (format === null) throw new ConvexError("Unknown sport format");
  if (format.sport !== args.sport) {
    throw new ConvexError("Format does not belong to this sport");
  }
  if (args.teamAId === args.teamBId) {
    throw new ConvexError("Pick two different teams");
  }
  const [teamA, teamB] = await Promise.all([
    ctx.db.get("teams", args.teamAId),
    ctx.db.get("teams", args.teamBId),
  ]);
  if (teamA === null || teamB === null) throw new ConvexError("Team not found");
  if (teamA.sport !== args.sport || teamB.sport !== args.sport) {
    throw new ConvexError("Both teams must play this sport");
  }

  const isDuplicate = (f: Doc<"fixtures">) =>
    f._id !== excludeId &&
    f.formatCode === args.formatCode &&
    f.stage === args.stage &&
    ((f.teamAId === args.teamAId && f.teamBId === args.teamBId) ||
      (f.teamAId === args.teamBId && f.teamBId === args.teamAId));
  const asA = await ctx.db
    .query("fixtures")
    .withIndex("by_team_a", (q) => q.eq("teamAId", args.teamAId))
    .collect();
  const asB = await ctx.db
    .query("fixtures")
    .withIndex("by_team_a", (q) => q.eq("teamAId", args.teamBId))
    .collect();
  if ([...asA, ...asB].some(isDuplicate)) {
    throw new ConvexError("This pairing already has a fixture at this stage");
  }
}

function normalizeScores(args: FixtureArgs) {
  return args.status === "scheduled"
    ? { scoreA: "", scoreB: "" }
    : { scoreA: args.scoreA.trim().slice(0, 32), scoreB: args.scoreB.trim().slice(0, 32) };
}

/** Public fixtures for a sport page (no login needed), newest first. */
export const listPublicBySport = query({
  args: { sport: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("fixtures")
      .withIndex("by_sport", (q) => q.eq("sport", args.sport))
      .collect();
    rows.sort((a, b) => b._creationTime - a._creationTime);
    const out = [];
    for (const f of rows) out.push(await fixtureWithNames(ctx, f));
    return out;
  },
});

/** Admin fixtures manager list (optionally filtered by sport). */
export const listAdmin = query({
  args: { sport: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    const rows = args.sport
      ? await ctx.db
          .query("fixtures")
          .withIndex("by_sport", (q) => q.eq("sport", args.sport!))
          .collect()
      : await ctx.db.query("fixtures").collect();
    rows.sort((a, b) => b._creationTime - a._creationTime);
    const out = [];
    for (const f of rows) out.push(await fixtureWithNames(ctx, f));
    return out;
  },
});

export const createFixture = mutation({
  args: fixtureArgs,
  returns: v.id("fixtures"),
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    await validateFixture(ctx, args);
    return await ctx.db.insert("fixtures", {
      sport: args.sport,
      formatCode: args.formatCode,
      teamAId: args.teamAId,
      teamBId: args.teamBId,
      stage: args.stage,
      date: args.date,
      venue: args.venue.trim().slice(0, 120),
      status: args.status,
      ...normalizeScores(args),
    });
  },
});

export const updateFixture = mutation({
  args: { fixtureId: v.id("fixtures"), ...fixtureArgs },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    const existing = await ctx.db.get("fixtures", args.fixtureId);
    if (existing === null) throw new ConvexError("Fixture not found");
    await validateFixture(ctx, args, args.fixtureId);
    await ctx.db.patch("fixtures", args.fixtureId, {
      sport: args.sport,
      formatCode: args.formatCode,
      teamAId: args.teamAId,
      teamBId: args.teamBId,
      stage: args.stage,
      date: args.date,
      venue: args.venue.trim().slice(0, 120),
      status: args.status,
      ...normalizeScores(args),
    });
    return null;
  },
});

export const deleteFixture = mutation({
  args: { fixtureId: v.id("fixtures") },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    const existing = await ctx.db.get("fixtures", args.fixtureId);
    if (existing === null) throw new ConvexError("Fixture not found");
    await ctx.db.delete("fixtures", args.fixtureId);
    return null;
  },
});
