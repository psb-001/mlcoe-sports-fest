import { query } from "./_generated/server";
import {
  getFormatByCode,
  getTeamMembers,
  requireAdmin,
  requirePasswordChanged,
} from "./lib/helpers";

/**
 * Admin stats row. Definitions match the current UI exactly:
 * - fullTeamCount: teams at squad size or marked full
 * - totalPlayerSlots: sum of roster sizes (a student in two teams counts
 *   twice — it is a slots count, not distinct students)
 */
export const getStats = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);

    const teams = await ctx.db.query("teams").collect();
    const fixtures = await ctx.db.query("fixtures").collect();

    let fullTeamCount = 0;
    let totalPlayerSlots = 0;
    const formatCache = new Map();
    for (const team of teams) {
      let format = formatCache.get(team.formatCode);
      if (format === undefined) {
        format = await getFormatByCode(ctx, team.formatCode);
        formatCache.set(team.formatCode, format);
      }
      const count = (await getTeamMembers(ctx, team._id)).length;
      totalPlayerSlots += count;
      if (team.status === "full" || (format !== null && count >= format.squadSize)) {
        fullTeamCount += 1;
      }
    }

    return {
      fullTeamCount,
      totalTeamCount: teams.length,
      fixtureCount: fixtures.length,
      totalPlayerSlots,
    };
  },
});

/** Seeded registrations with claim status (admin portal groundwork). */
export const listRegistrations = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireAdmin(ctx);
    requirePasswordChanged(viewer);
    const rows = await ctx.db.query("registrations").collect();
    return rows
      .sort(
        (a, b) =>
          a.branch.localeCompare(b.branch) ||
          Number(a.roll || 0) - Number(b.roll || 0),
      )
      .map((r) => ({
        _id: r._id,
        email: r.email,
        name: r.name,
        branch: r.branch,
        year: r.year,
        roll: r.roll,
        prn: r.prn ?? null,
        role: r.role,
        claimed: r.claimedBy !== undefined,
        claimedAt: r.claimedAt ?? null,
      }));
  },
});
