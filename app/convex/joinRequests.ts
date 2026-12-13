import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  getFormatByCode,
  getTeamMembers,
  isTeamMember,
  latestRequestFor,
  publicSummary,
  requirePasswordChanged,
  requireUser,
} from "./lib/helpers";

/**
 * "I want to join": one tap sends a pending request to the captain.
 * Scope is branch-locked for students (own-branch teams only) — the same
 * isolation as the feed. One pending request per student per team.
 */
export const sendJoinRequest = mutation({
  args: { teamId: v.id("teams") },
  returns: v.id("joinRequests"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requirePasswordChanged(user);
    if (user.role === "admin") {
      throw new ConvexError("Admins don't join teams");
    }
    const team = await ctx.db.get("teams", args.teamId);
    if (team === null) throw new ConvexError("Team not found");
    if (team.branch !== user.branch) {
      throw new ConvexError("You can only join teams from your branch");
    }
    if (team.captainId === user._id) {
      throw new ConvexError("You're already the captain of this team");
    }
    if ((await isTeamMember(ctx, team._id, user._id)) !== null) {
      throw new ConvexError("You're already on this team");
    }
    const latest = await latestRequestFor(ctx, team._id, user._id);
    if (latest?.status === "pending") {
      throw new ConvexError("Request already sent");
    }
    if (latest?.status === "approved") {
      throw new ConvexError("You're already on this team");
    }

    const format = await getFormatByCode(ctx, team.formatCode);
    const members = await getTeamMembers(ctx, team._id);
    if (
      team.status === "closed" ||
      team.status === "full" ||
      (format !== null && members.length >= format.squadSize)
    ) {
      throw new ConvexError("This team is full");
    }

    return await ctx.db.insert("joinRequests", {
      teamId: team._id,
      studentId: user._id,
      status: "pending",
    });
  },
});

/**
 * Captain decision, in one Convex transaction: capacity is re-checked,
 * membership inserted, request marked, and the team flips to `full` at
 * squad size — atomically, so a roster can never overfill.
 */
export const decideJoinRequest = mutation({
  args: {
    requestId: v.id("joinRequests"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requirePasswordChanged(user);
    const request = await ctx.db.get("joinRequests", args.requestId);
    if (request === null) throw new ConvexError("Request not found");
    const team = await ctx.db.get("teams", request.teamId);
    if (team === null) throw new ConvexError("Team not found");
    if (team.captainId !== user._id) {
      throw new ConvexError("Only the team captain can decide requests");
    }
    if (request.status !== "pending") {
      throw new ConvexError("This request has already been decided");
    }

    if (args.decision === "approved") {
      const format = await getFormatByCode(ctx, team.formatCode);
      const members = await getTeamMembers(ctx, team._id);
      if (
        team.status === "closed" ||
        team.status === "full" ||
        (format !== null && members.length >= format.squadSize)
      ) {
        throw new ConvexError("Squad is already full");
      }
      if ((await isTeamMember(ctx, team._id, request.studentId)) !== null) {
        throw new ConvexError("Student is already on the team");
      }
      await ctx.db.insert("teamMembers", {
        teamId: team._id,
        userId: request.studentId,
        isCaptain: false,
      });
      await ctx.db.patch("joinRequests", request._id, { status: "approved" });
      if (format !== null && members.length + 1 >= format.squadSize) {
        await ctx.db.patch("teams", team._id, { status: "full" });
      }
    } else {
      await ctx.db.patch("joinRequests", request._id, { status: "declined" });
    }
    return null;
  },
});

/** Captain (or admin) inbox for one team, newest first, with phones. */
export const listRequestsForTeam = query({
  args: { teamId: v.id("teams") },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    requirePasswordChanged(viewer);
    const team = await ctx.db.get("teams", args.teamId);
    if (team === null) throw new ConvexError("Team not found");
    if (viewer.role !== "admin" && team.captainId !== viewer._id) {
      throw new ConvexError("Only the team captain can see these requests");
    }

    const requests = await ctx.db
      .query("joinRequests")
      .withIndex("by_team", (q) => q.eq("teamId", team._id))
      .collect();
    requests.sort((a, b) => b._creationTime - a._creationTime);

    const out = [];
    for (const r of requests) {
      const student = await ctx.db.get("users", r.studentId);
      out.push({
        _id: r._id,
        teamId: r.teamId,
        status: r.status,
        student: student ? publicSummary(student) : null,
        phone: student?.phone ?? null,
      });
    }
    return out;
  },
});
