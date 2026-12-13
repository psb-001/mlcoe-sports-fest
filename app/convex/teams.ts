import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  enrichedRoster,
  enrichTeam,
  type EnrichedTeam,
  fixturesForTeam,
  fixtureWithNames,
  getFormatByCode,
  publicSummary,
  requireAdmin,
  requirePasswordChanged,
  requireUser,
} from "./lib/helpers";

const teamIdArg = v.id("teams");

/** Create a team in the caller's own branch; caller becomes captain/member. */
export const createTeam = mutation({
  args: {
    name: v.string(),
    formatCode: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.id("teams"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requirePasswordChanged(user);
    if (user.role === "admin") {
      throw new ConvexError("Admins manage the fest from the admin portal");
    }
    const name = args.name.trim();
    if (name.length < 2 || name.length > 60) {
      throw new ConvexError("Team name must be 2–60 characters");
    }
    const format = await getFormatByCode(ctx, args.formatCode);
    if (format === null) throw new ConvexError("Unknown sport format");

    const teamId = await ctx.db.insert("teams", {
      name,
      formatCode: format.code,
      sport: format.sport,
      branch: user.branch,
      captainId: user._id,
      status: format.squadSize === 1 ? "full" : "forming",
      ...(args.note?.trim() ? { note: args.note.trim().slice(0, 500) } : {}),
    });
    await ctx.db.insert("teamMembers", {
      teamId,
      userId: user._id,
      isCaptain: true,
    });
    return teamId;
  },
});

/**
 * Student feed. Branch isolation is enforced server-side: students only
 * ever receive teams from their own branch (any client-side filter is
 * cosmetic); admins receive all teams.
 */
export const listFeed = query({
  args: {
    sport: v.optional(v.string()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    requirePasswordChanged(viewer);

    const all =
      viewer.role === "admin"
        ? await ctx.db.query("teams").collect()
        : await ctx.db
            .query("teams")
            .withIndex("by_branch", (q) => q.eq("branch", viewer.branch))
            .collect();
    const totalBranchTeams = all.length;

    const needle = args.search?.trim().toLowerCase();
    const formatCache = new Map();
    const enriched = [];
    for (const team of all) {
      if (args.sport && team.sport !== args.sport) continue;
      const e = await enrichTeam(ctx, team, viewer, { formatCache });
      if (
        needle &&
        !team.name.toLowerCase().includes(needle) &&
        !(e.captain?.name.toLowerCase().includes(needle) ?? false)
      ) {
        continue;
      }
      enriched.push(e);
    }
    enriched.sort((a, b) => Number(a.isFull) - Number(b.isFull));
    return { teams: enriched, totalBranchTeams };
  },
});

/** One team + roster. Students may only open teams from their own branch. */
export const getTeam = query({
  args: { teamId: teamIdArg },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    requirePasswordChanged(viewer);
    const team = await ctx.db.get("teams", args.teamId);
    if (team === null) return null;
    if (viewer.role !== "admin" && team.branch !== viewer.branch) return null;

    const enriched = await enrichTeam(ctx, team, viewer);
    const canSeePhone =
      viewer.role === "admin" || team.captainId === viewer._id;
    const roster = await enrichedRoster(ctx, team, canSeePhone);
    const fixtures = await fixturesForTeam(ctx, team._id);
    const fixtureRows = [];
    for (const f of fixtures) fixtureRows.push(await fixtureWithNames(ctx, f));

    return { team: enriched, roster, fixtures: fixtureRows };
  },
});

/** Teams the caller captains or has joined. */
export const listMyTeams = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    requirePasswordChanged(viewer);
    const memberships = await ctx.db
      .query("teamMembers")
      .withIndex("by_user", (q) => q.eq("userId", viewer._id))
      .collect();

    const formatCache = new Map();
    const out = [];
    for (const m of memberships) {
      const team = await ctx.db.get("teams", m.teamId);
      if (team === null) continue;
      const e = await enrichTeam(ctx, team, viewer, { formatCache });
      out.push({ ...e, myRole: m.isCaptain ? "captain" : "member" });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  },
});

/** Admin-only teams table (all branches), UI sort: fill % desc, size desc, name. */
export const listAdminTeams = query({
  args: {
    sport: v.optional(v.string()),
    status: v.optional(
      v.union(v.literal("all"), v.literal("forming"), v.literal("full")),
    ),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    let teams = await ctx.db.query("teams").collect();
    if (args.sport) teams = teams.filter((t) => t.sport === args.sport);

    const needle = args.search?.trim().toLowerCase();
    const formatCache = new Map();
    const out: EnrichedTeam[] = [];
    for (const team of teams) {
      const e = await enrichTeam(ctx, team, viewer, {
        includeCaptainPhone: true,
        formatCache,
      });
      if (args.status === "full" && !e.isFull) continue;
      if (args.status === "forming" && e.isFull) continue;
      if (
        needle &&
        !`${team.name} ${e.captain?.name ?? ""} ${team.branch}`
          .toLowerCase()
          .includes(needle)
      ) {
        continue;
      }
      out.push(e);
    }
    const pct = (t: (typeof out)[number]) =>
      t.squadSize > 0 ? t.memberCount / t.squadSize : 0;
    out.sort(
      (a, b) =>
        pct(b) - pct(a) || b.memberCount - a.memberCount || a.name.localeCompare(b.name),
    );
    return { teams: out, totalTeams: teams.length };
  },
});

/** Admin-only team detail: roster with phones, requests, fixtures. */
export const getAdminTeam = query({
  args: { teamId: teamIdArg },
  handler: async (ctx, args) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    const team = await ctx.db.get("teams", args.teamId);
    if (team === null) return null;

    const enriched = await enrichTeam(ctx, team, viewer, {
      includeCaptainPhone: true,
    });
    const roster = await enrichedRoster(ctx, team, true);

    const requests = await ctx.db
      .query("joinRequests")
      .withIndex("by_team", (q) => q.eq("teamId", team._id))
      .collect();
    requests.sort((a, b) => b._creationTime - a._creationTime);
    const withStudents = [];
    for (const r of requests) {
      const student = await ctx.db.get("users", r.studentId);
      withStudents.push({
        _id: r._id,
        status: r.status,
        student: student ? publicSummary(student) : null,
        phone: student?.phone ?? null,
      });
    }
    const pendingRequests = withStudents.filter((r) => r.status === "pending");
    const decidedCount = withStudents.length - pendingRequests.length;

    const fixtures = await fixturesForTeam(ctx, team._id);
    const fixtureRows = [];
    for (const f of fixtures) fixtureRows.push(await fixtureWithNames(ctx, f));

    return {
      team: enriched,
      roster,
      pendingRequests,
      decidedCount,
      fixtures: fixtureRows,
    };
  },
});
