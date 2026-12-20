import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Convex holds ONLY the live-score/fixture data (realtime scoreboard).
// Students, teams and join requests live in Cloudflare D1 behind the Worker
// API; identity is Better Auth. Fixtures reference D1 teams by their string id
// and carry a snapshot of the team names, so no cross-database joins are needed.
export const stageValidator = v.union(
  v.literal("League"),
  v.literal("Qualifier"),
  v.literal("Semi-final"),
  v.literal("Final"),
);
export const fixtureStatusValidator = v.union(
  v.literal("scheduled"),
  v.literal("live"),
  v.literal("completed"),
);

export default defineSchema({
  fixtures: defineTable({
    sport: v.string(),
    formatCode: v.string(),
    teamAId: v.string(), // D1 teams.id
    teamBId: v.string(), // D1 teams.id
    teamAName: v.string(),
    teamBName: v.string(),
    stage: stageValidator,
    date: v.string(), // yyyy-mm-dd or "" = TBC
    venue: v.string(), // "" = TBC
    status: fixtureStatusValidator,
    scoreA: v.string(),
    scoreB: v.string(),
  })
    .index("by_sport", ["sport"])
    .index("by_sport_status", ["sport", "status"])
    .index("by_team_a", ["teamAId"])
    .index("by_team_b", ["teamBId"]),
});
