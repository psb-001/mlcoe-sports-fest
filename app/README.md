# MLCOE Sports Fest — App

Vite + React 19 SPA backed by a Cloudflare Worker API (Hono + Drizzle ORM on D1 + Better Auth), Convex for real-time match fixtures/scores, and Sanity CMS for editorial media.

## Architecture

| Concern | Stack / Location | Notes |
|---|---|---|
| **Identity & sessions** | **Better Auth** (`1.7.x`) mounted at `/api/auth/*` ([`worker/auth.ts`](worker/auth.ts)) | Username (`PRN` / staff username) + email sign-in with public sign-up disabled (`disableSignUp: true`). `httpOnly` + `sameSite=lax` session cookies (7-day TTL, 5-min cookie cache), WebCrypto **PBKDF2-SHA256** password hashing ([`worker/password.ts`](worker/password.ts)), and RS256 JWT/JWKS plugin (`/api/auth/token`, `/api/auth/jwks`). |
| **Worker API & validation** | **Hono** + **Zod v4** (`@hono/zod-validator`) ([`worker/index.ts`](worker/index.ts), [`worker/routes/`](worker/routes/)) | Single Cloudflare Worker (`wrangler.jsonc`) serves `/api/auth/*`, `/api/*`, and static SPA assets from `dist/`. All JSON payloads are validated via Zod v4 with uniform `400 { error }` responses. |
| **Students, teams & formats DB** | **Cloudflare D1** (`mlcoe-sports-fest`) via **Drizzle ORM** ([`worker/db/schema.ts`](worker/db/schema.ts), [`migrations/`](migrations/)) | Stores Better Auth tables (`user`, `session`, `account`, `verification`, `jwks`) alongside domain tables (`students`, `sport_formats`, `teams`, `team_members`, `join_requests`). |
| **Frontend state, forms & UI** | **React 19** + **TanStack Query v5** + **React Hook Form** + **Zod v4** + **Sonner** | Typed API client and cache keys in [`src/api/`](src/api/), shared form schemas in [`src/lib/schemas.ts`](src/lib/schemas.ts), branded toast notifications in [`src/components/Toaster.tsx`](src/components/Toaster.tsx), and route-level code splitting in [`src/App.tsx`](src/App.tsx). |
| **Live scores & fixtures** | **Convex** (`customJwt` RS256) ([`convex/fixtures.ts`](convex/fixtures.ts), [`convex/auth.config.ts`](convex/auth.config.ts)) | Only Convex table is `fixtures`. Public reads (`listPublicBySport`) are open; writes require a Better Auth RS256 JWT (`aud: "convex"`, verified via `${BETTER_AUTH_URL}/api/auth/jwks`) with a top-level `role` claim (`admin` = full CRUD, `scorer` = score updates only). Lazily scoped via [`FixturesProvider`](src/auth/convexAuth.tsx) to fixture routes only. |
| **Gallery & volunteers CMS** | **Sanity CMS** (embedded Studio at `/studio`) ([`src/sanity/`](src/sanity/)) | Editors publish gallery photos and volunteer profiles directly from `/studio` with no code changes. See [`SANITY.md`](SANITY.md) for one-time project setup. |
| **Motion & smooth scroll** | **GSAP** (`ScrollTrigger`) + **Lenis** ([`src/lib/motion.ts`](src/lib/motion.ts), [`src/lib/SmoothScrollProvider.tsx`](src/lib/SmoothScrollProvider.tsx)) | Lenis (`autoRaf: true`, `respectReducedMotion: true`) is route-scoped to public editorial pages (`/`, `/sport/:slug`, `/gallery`, `/volunteers`); dashboards (`/app/*`, `/admin/*`, `/login`, `/studio/*`) keep native scrolling. |

## Login & forced first-login password rotation

Accounts are pre-provisioned by organisers before the fest — public registration is disabled.

1. **Two-door login (`/login`)**:
   - **Student door**: PRN (or registered college email) + common temporary password distributed by organisers.
   - **Admin door (`/login?role=admin`)**: organiser username (default `fest.admin`) + admin password.
   - Immediately after Better Auth signs the user in, the client fetches `GET /api/me` and rejects cross-portal logins (students cannot enter `/admin`; admins must use the Admin tab).
2. **Workers Free-tier safe password hashing**:
   - [`worker/password.ts`](worker/password.ts) hashes and verifies passwords with native WebCrypto `crypto.subtle` **PBKDF2-SHA256** (`100,000` iterations, 16-byte random salt, 32-byte derived key, constant-time verification) stored as `pbkdf2_sha256$100000$<salt>$<key>`.
   - Because `crypto.subtle` executes natively outside JS (<1 ms JS CPU time), hundreds of concurrent logins stay comfortably inside the Cloudflare Workers Free-tier 10 ms CPU budget.
3. **Forced password rotation on first login**:
   - Provisioned students start with `students.must_change_password = 1`.
   - On first `/api/me`, the Worker resolves and links the Better Auth user to `students.auth_user_id` and records `claimed_at`.
   - While `must_change_password === 1`, `requireAuth({ passwordChanged: true })` blocks all team, branch, and admin endpoints with HTTP `403`, and `StudentGuard` / `AdminGuard` renders `<ForcePasswordChange />`.
   - Submitting a new password (10–128 chars) calls **`POST /api/me/change-password`**, which verifies the current password in constant time, derives the new PBKDF2-SHA256 hash, and runs an **atomic D1 batch (`db.batch`)** that updates `account.password`, revokes all other sessions for that user, and clears `students.must_change_password = 0`.
4. **Server-side isolation & privacy**:
   - Branch isolation, captain-only roster/request actions, one-pending-join-request enforcement (`0002_join_requests_one_pending.sql`), and phone/PRN/email redaction in peer responses (`publicSummary`) are enforced server-side in the Worker.
   - Signing out (`signOutGlobal`) terminates the Better Auth session and clears the entire TanStack Query cache so no student data lingers on shared college devices.

## Local development

### 1. Install & configure local Worker secrets

```bash
npm install
cp .dev.vars.example .dev.vars
```

`.dev.vars` is git-ignored and read by `wrangler dev`. Defaults in [`.dev.vars.example`](.dev.vars.example) work out of the box for local testing:

```ini
ENVIRONMENT=development
BETTER_AUTH_SECRET=local-dev-secret-change-me-32-chars-minimum
BETTER_AUTH_URL=http://localhost:5173
SEED_TOKEN=local-test-token
SPORTS_STUDENT_TEMP_PASSWORD=Mlcoe@2026!
ADMIN_PASSWORD=Admin@Mlcoe2026!
```

Optional frontend env vars live in `app/.env.local` (also git-ignored):
- `VITE_CONVEX_URL` — enables real-time fixtures on `/sport/:slug` and `/admin`
- `VITE_SANITY_PROJECT_ID` + `VITE_SANITY_DATASET=production` — enables Sanity CMS content and `/studio` (see [`SANITY.md`](SANITY.md))

### 2. Migrate D1, run servers & seed/provision data

```bash
# Apply all D1 migrations (0001 -> 0003_better_auth.sql) to local D1
npm run db:migrate:local

# Terminal 1: Cloudflare Worker + local D1 on :8787
npm run dev:worker

# Terminal 2: Vite SPA on :5173 (proxies /api -> :8787 with changeOrigin: false)
npm run dev
```

In a third terminal, populate local D1 + Better Auth logins using the deterministic 16-student multi-branch demo cohort (`CSE`, `AIML`, `IT`, `ENTC`) plus `fest.admin` and `fest.scorer`:

```bash
# Seed D1 rows + 12 sport formats (also provisions Better Auth accounts when passwords are in .dev.vars)
npm run seed -- --demo

# Explicit Better Auth + D1 provisioning (validates passwords; supports --dry-run and --force-reset)
npm run provision -- --demo
```

> Omit `-- --demo` to load the real organiser cohort from `../student json/student_rollno_email.json` (and optional `students_by_branch.json`).

Demo credentials (with default `.dev.vars.example` values):
- **Student**: `2024BTCS001` (or `2024BTAI001`, `2024BTIT001`, `2024BTET001`) / `Mlcoe@2026!` (prompts for password rotation on first login)
- **Admin**: `fest.admin` / `Admin@Mlcoe2026!` (via `/login?role=admin`)
- **Scorer**: `fest.scorer` / `Admin@Mlcoe2026!`

### 3. Verify, test & build

```bash
npm run test:api     # Multi-account API integration test against the local Worker
npm run typecheck    # TypeScript project build check + Worker tsconfig check
npm run lint         # oxlint across frontend and worker
npm run build        # Typecheck + production Vite bundle into dist/
```

*(For isolated offline smoke tests only, setting `ENVIRONMENT=development` and `ALLOW_DEV_AUTH=true` in `.dev.vars` enables an `x-dev-username` header bypass in [`worker/middleware/auth.ts`](worker/middleware/auth.ts). The middleware hard-blocks this whenever `ENVIRONMENT=production`.)*

## Production deployment checklist

Run these steps in order for a fresh production release or migration:

1. **Apply remote D1 migrations** (includes [`migrations/0003_better_auth.sql`](migrations/0003_better_auth.sql), which creates `user`, `session`, `account`, `verification`, `jwks` and adds `students.auth_user_id` without dropping existing rows):
   ```bash
   npm run db:migrate:remote
   ```
2. **Set Cloudflare Worker secrets** on `mlcoe-sports-fest`:
   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET            # 32+ char random secret
   npx wrangler secret put BETTER_AUTH_URL               # e.g. https://sports.mlcoe.edu (no trailing slash)
   npx wrangler secret put SEED_TOKEN                    # random token for /api/admin/seed & /api/admin/reset-login
   npx wrangler secret put SPORTS_STUDENT_TEMP_PASSWORD  # common student temporary password (min 8 chars)
   npx wrangler secret put ADMIN_PASSWORD                # organiser admin password (min 8 chars)
   # Optional (defaults to ADMIN_PASSWORD):
   npx wrangler secret put SCORER_PASSWORD
   ```
3. **Set Vite build variables** (if using Convex live scores and/or Sanity CMS) in your build environment before building:
   - `VITE_CONVEX_URL`
   - `VITE_SANITY_PROJECT_ID` and `VITE_SANITY_DATASET=production`
4. **Build and deploy the Worker + SPA**:
   ```bash
   npm run deploy   # runs `npm run build && wrangler deploy`
   ```
   Verify `GET https://<your-domain>/api/health` returns `{"ok":true}` and `GET https://<your-domain>/api/auth/jwks` returns the RS256 JWKS document.
5. **Configure Convex `BETTER_AUTH_URL` for RS256 JWKS verification and deploy**:
   ```bash
   npx convex env set BETTER_AUTH_URL https://<your-domain>
   npx convex deploy
   ```
   `BETTER_AUTH_URL` in Convex **must exactly match** the Worker's `BETTER_AUTH_URL` (no trailing slash) so Convex validates both the `iss` claim and `${BETTER_AUTH_URL}/api/auth/jwks`.
6. **Provision EVERY student & staff account into production** (unlimited users — no 100-user dev cap; idempotent; batches 10 rows per request to stay safely within Workers Free-tier D1 and CPU limits):
   ```bash
   # Option A: Provision directly from the college student JSON files (FY + SY)
   npm run provision -- --dry-run
   API_BASE=https://<your-domain> \
   SEED_TOKEN=<same-as-secret> \
   SPORTS_STUDENT_TEMP_PASSWORD=<same-as-secret> \
   ADMIN_PASSWORD=<same-as-secret> \
   npm run provision

   # Option B: Provision Better Auth logins for EVERY student ALREADY seeded in remote D1 (no JSON needed)
   API_BASE=https://<your-domain> \
   SEED_TOKEN=<same-as-secret> \
   SPORTS_STUDENT_TEMP_PASSWORD=<same-as-secret> \
   ADMIN_PASSWORD=<same-as-secret> \
   npm run provision -- --from-d1
   ```
7. **Post-deploy smoke check**:
   - Sign in as a test student with the temporary password → confirm `<ForcePasswordChange />` appears and `POST /api/me/change-password` unlocks `/app`.
   - Sign in as `fest.admin` via `/login?role=admin` → confirm `/admin` loads D1 stats and Convex fixture mutations succeed.

## Scripts & admin recovery endpoints

- `npm run seed` ([`scripts/seed.mjs`](scripts/seed.mjs)) — idempotent D1 seed of students, staff (`fest.admin`, `fest.scorer`), and 12 sport formats via `POST /api/admin/seed` (`--demo`, `--dry-run`).
- `npm run provision` ([`scripts/provision.mjs`](scripts/provision.mjs)) — idempotent Better Auth + D1 provisioning via `POST /api/admin/seed` or `POST /api/admin/provision-existing` (`--from-d1`, `--demo`, `--dry-run`, `--force-reset`).
- `npm run test:api` ([`scripts/test-multi-account.mjs`](scripts/test-multi-account.mjs)) — end-to-end multi-account API, RS256 JWKS/JWT, RBAC, privacy, and concurrent burst test suite.
- `npm run test:e2e` ([`scripts/test-browser-e2e.mjs`](scripts/test-browser-e2e.mjs)) — real headless Chromium Playwright multi-account desktop + mobile E2E suite.
- `POST /api/admin/reset-login` (requires `x-seed-token` header, verified in constant time) — resets a student's Better Auth password back to the temporary password, revokes active sessions, and re-enables `must_change_password = 1`. Refuses if the student has already rotated their password unless `{ "prn": "...", "force": true }` is explicitly sent.
