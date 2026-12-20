<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

`node_modules/convex/docs/index.md` lists every page.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

## Project Architecture

This repository splits responsibilities cleanly across three backends — do **not** blur these boundaries:

- **Cloudflare Worker + Hono + Drizzle ORM + Cloudflare D1 + Better Auth** (`app/worker/`, `app/migrations/`) own **all core application features**: authentication (`/api/auth/*`), sessions, forced first-login password rotation, per-account rate limiting, students, sport formats, branch-isolated teams, rosters, race-safe join requests, privacy redaction, and admin stats/recovery.
- **Convex** (`app/convex/`) owns **ONLY `fixtures`** — realtime match schedules and live scores on `/sport/:slug` and `/admin` (public reads, writes gated via Better Auth RS256 JWKS JWT). Do not move auth, students, teams, or registrations into Convex.
- **Sanity CMS** (`app/src/sanity/`) owns **editorial media ONLY**: gallery photos (`/gallery`) and volunteer profiles (`/volunteers`), managed via embedded Studio at `/studio`.
