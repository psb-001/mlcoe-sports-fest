import { asc } from "drizzle-orm";
import { Hono } from "hono";
import { etag } from "hono/etag";
import { sportFormats } from "../db";
import type { AppEnv } from "../middleware/auth";

export const formatsRoutes = new Hono<AppEnv>();

const FORMATS_CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

function getDefaultEdgeCache(): Cache | null {
  try {
    if (typeof caches === "undefined") return null;
    return (caches as CacheStorage & { default?: Cache }).default ?? null;
  } catch {
    return null;
  }
}

function buildFormatsCacheKey(requestUrl: string): Request {
  return new Request(new URL("/api/sports/formats", requestUrl).toString(), {
    method: "GET",
  });
}

/** Best-effort invalidation of Cloudflare Edge Cache after seeding sport_formats. */
export async function invalidateFormatsEdgeCache(requestUrl: string): Promise<void> {
  const edgeCache = getDefaultEdgeCache();
  if (!edgeCache) return;
  try {
    await edgeCache.delete(buildFormatsCacheKey(requestUrl));
  } catch {
    // Edge Cache is optional in local/test runtimes.
  }
}

formatsRoutes.use("/sports/formats", etag());

formatsRoutes.get("/sports/formats", async (c) => {
  const edgeCache = getDefaultEdgeCache();
  const cacheKey = edgeCache ? buildFormatsCacheKey(c.req.url) : null;

  if (edgeCache && cacheKey) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        // Clone headers into a mutable Response so downstream etag() & secureHeaders() work cleanly.
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: new Headers(cached.headers),
        });
      }
    } catch {
      // Fall through to D1 when Edge Cache is unavailable.
    }
  }

  const db = c.get("db");
  const rows = await db
    .select()
    .from(sportFormats)
    .orderBy(asc(sportFormats.sortOrder), asc(sportFormats.code));

  const payload = rows.map((r) => ({
    code: r.code,
    label: r.label,
    sport: r.sport,
    squadSize: r.squadSize,
    kind: r.kind,
  }));

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Cache-Control": FORMATS_CACHE_CONTROL,
    },
  });

  if (edgeCache && cacheKey) {
    try {
      const putPromise = edgeCache.put(cacheKey, response.clone()).catch(() => undefined);
      try {
        c.executionCtx.waitUntil(putPromise);
      } catch {
        // No ExecutionContext (e.g. direct app.request unit invocation)
      }
    } catch {
      // Ignore cache write failures.
    }
  }

  return response;
});
