import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const roleValidator = v.union(v.literal("student"), v.literal("admin"));

export default defineSchema({
  // App users (Convex Auth `users` table). Created as an empty placeholder
  // at sign-up (`isRegistered: false`); `claimMyProfile` copies the
  // pre-seeded `registrations` row in and flips `isRegistered` to true.
  // Every app function requires a registered user, so a self-created
  // account has no access until organisers pre-register its email.
  users: defineTable({
    name: v.string(),
    email: v.string(), // college/personal email; also the login username
    initials: v.string(),
    branch: v.string(), // CSE | AIML | ENTC | IT (admins: "-")
    year: v.string(), // SY for the seeded second-year batch (admins: "-")
    roll: v.string(), // class roll derived from PRN suffix (admins: "-")
    phone: v.optional(v.string()),
    prn: v.optional(v.string()),
    role: roleValidator,
    mustChangePassword: v.boolean(),
    isRegistered: v.boolean(),
  })
    .index("by_email", ["email"])
    .index("by_branch", ["branch"])
    .index("by_role", ["role"]),

  // Pre-seeded student/admin allowlist (organisers seed from the student
  // JSON; claimed on first sign-up via users.claimMyProfile).
  registrations: defineTable({
    email: v.string(),
    name: v.string(),
    branch: v.string(),
    year: v.string(),
    roll: v.string(),
    prn: v.optional(v.string()),
    phone: v.optional(v.string()),
    role: roleValidator,
    claimedBy: v.optional(v.id("users")),
    claimedAt: v.optional(v.number()),
  }).index("by_email", ["email"]),

  // Sport formats config (squad sizes are authoritative for roster rules).
  sportFormats: defineTable({
    code: v.string(),
    label: v.string(),
    sport: v.string(),
    squadSize: v.number(),
    kind: v.union(v.literal("team"), v.literal("duo"), v.literal("single")),
  })
    .index("by_code", ["code"])
    .index("by_sport", ["sport"]),

  teams: defineTable({
    name: v.string(),
    formatCode: v.string(),
    sport: v.string(), // denormalized from the format at creation
    branch: v.string(), // captain's branch; students only ever see their own
    captainId: v.id("users"),
    status: v.union(v.literal("forming"), v.literal("full"), v.literal("closed")),
    note: v.optional(v.string()),
  })
    .index("by_branch", ["branch"])
    .index("by_sport", ["sport"])
    .index("by_captain", ["captainId"])
    .index("by_format", ["formatCode"]),

  teamMembers: defineTable({
    teamId: v.id("teams"),
    userId: v.id("users"),
    isCaptain: v.boolean(),
  })
    .index("by_team_user", ["teamId", "userId"])
    .index("by_user", ["userId"]),

  joinRequests: defineTable({
    teamId: v.id("teams"),
    studentId: v.id("users"),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("declined")),
  })
    .index("by_team", ["teamId"])
    .index("by_team_student", ["teamId", "studentId"])
    .index("by_student", ["studentId"]),

  fixtures: defineTable({
    sport: v.string(),
    formatCode: v.string(),
    teamAId: v.id("teams"),
    teamBId: v.id("teams"),
    stage: v.union(
      v.literal("League"),
      v.literal("Qualifier"),
      v.literal("Semi-final"),
      v.literal("Final"),
    ),
    date: v.string(), // ISO yyyy-mm-dd or "" = TBC
    venue: v.string(), // "" = TBC
    status: v.union(v.literal("scheduled"), v.literal("live"), v.literal("completed")),
    scoreA: v.string(),
    scoreB: v.string(),
  })
    .index("by_sport", ["sport"])
    .index("by_team_a", ["teamAId"])
    .index("by_team_b", ["teamBId"]),
});
