import { query } from "./_generated/server";

/** Public sport formats config (landing/sport pages + create-team form). */
export const listFormats = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("sportFormats").collect();
    rows.sort((a, b) => a._creationTime - b._creationTime);
    return rows.map((f) => ({
      code: f.code,
      label: f.label,
      sport: f.sport,
      squadSize: f.squadSize,
      kind: f.kind,
    }));
  },
});
