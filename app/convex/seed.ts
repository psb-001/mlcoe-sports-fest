import { ConvexError, v } from "convex/values";
import { env, mutation } from "./_generated/server";
import { normalizeEmail } from "./lib/helpers";
import { roleValidator } from "./schema";

/**
 * One-off organiser seeding, gated by the `SEED_TOKEN` deployment env var.
 * Flow: `npx convex env set SEED_TOKEN <secret>`, run `npm run seed` in
 * app/, then `npx convex env remove SEED_TOKEN` to seal the mutations.
 */
function assertSeedToken(token: string) {
  const expected = (env as { SEED_TOKEN?: string }).SEED_TOKEN;
  if (!expected || token !== expected) {
    throw new ConvexError("Invalid seed token (is SEED_TOKEN set on the deployment?)");
  }
}

const registrationRow = v.object({
  email: v.string(),
  name: v.string(),
  branch: v.string(),
  year: v.string(),
  roll: v.string(),
  prn: v.optional(v.string()),
  phone: v.optional(v.string()),
  role: roleValidator,
});

/** Insert pre-registration allowlist rows (idempotent by email). */
export const addRegistrations = mutation({
  args: { seedToken: v.string(), rows: v.array(registrationRow) },
  returns: v.object({ inserted: v.number(), skipped: v.number() }),
  handler: async (ctx, args) => {
    assertSeedToken(args.seedToken);
    let inserted = 0;
    let skipped = 0;
    for (const row of args.rows) {
      const email = normalizeEmail(row.email);
      if (!email) {
        skipped++;
        continue;
      }
      const existing = await ctx.db
        .query("registrations")
        .withIndex("by_email", (q) => q.eq("email", email))
        .unique();
      if (existing !== null) {
        skipped++;
        continue;
      }
      await ctx.db.insert("registrations", {
        email,
        name: row.name,
        branch: row.branch,
        year: row.year,
        roll: row.roll,
        role: row.role,
        ...(row.prn ? { prn: row.prn } : {}),
        ...(row.phone ? { phone: row.phone } : {}),
      });
      inserted++;
    }
    return { inserted, skipped };
  },
});

const FORMATS = [
  { code: "football", label: "Football · 11-a-side", sport: "Football", squadSize: 15, kind: "team" },
  { code: "cricket", label: "Cricket · 11-a-side", sport: "Cricket", squadSize: 15, kind: "team" },
  { code: "volleyball", label: "Volleyball · 6-a-side", sport: "Volleyball", squadSize: 12, kind: "team" },
  { code: "kabaddi", label: "Kabaddi · 7 on court", sport: "Kabaddi", squadSize: 12, kind: "team" },
  { code: "kho-kho", label: "Kho-Kho · 9 on court", sport: "Kho-Kho", squadSize: 12, kind: "team" },
  { code: "badminton-singles", label: "Badminton · Singles", sport: "Badminton", squadSize: 1, kind: "single" },
  { code: "badminton-doubles", label: "Badminton · Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo" },
  { code: "badminton-mixed", label: "Badminton · Mixed Doubles (pair)", sport: "Badminton", squadSize: 2, kind: "duo" },
  { code: "tt-singles", label: "Table Tennis · Singles", sport: "Table Tennis", squadSize: 1, kind: "single" },
  { code: "tt-doubles", label: "Table Tennis · Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo" },
  { code: "tt-mixed", label: "Table Tennis · Mixed Doubles (pair)", sport: "Table Tennis", squadSize: 2, kind: "duo" },
  { code: "chess", label: "Chess · Single entry", sport: "Chess", squadSize: 1, kind: "single" },
] as const;

/** Insert the sport formats config (idempotent by code). */
export const seedFormats = mutation({
  args: { seedToken: v.string() },
  returns: v.object({ inserted: v.number(), skipped: v.number() }),
  handler: async (ctx, args) => {
    assertSeedToken(args.seedToken);
    let inserted = 0;
    let skipped = 0;
    for (const f of FORMATS) {
      const existing = await ctx.db
        .query("sportFormats")
        .withIndex("by_code", (q) => q.eq("code", f.code))
        .unique();
      if (existing !== null) {
        skipped++;
        continue;
      }
      await ctx.db.insert("sportFormats", { ...f });
      inserted++;
    }
    return { inserted, skipped };
  },
});
