import { asc } from "drizzle-orm";
import { Hono } from "hono";
import { sportFormats } from "../db";
import type { AppEnv } from "../middleware/auth";

export const formatsRoutes = new Hono<AppEnv>();

formatsRoutes.get("/sports/formats", async (c) => {
  const db = c.get("db");
  const rows = await db
    .select()
    .from(sportFormats)
    .orderBy(asc(sportFormats.sortOrder), asc(sportFormats.code));

  c.header("Cache-Control", "public, max-age=300");
  return c.json(
    rows.map((r) => ({
      code: r.code,
      label: r.label,
      sport: r.sport,
      squadSize: r.squadSize,
      kind: r.kind,
    })),
  );
});
