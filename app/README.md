# MLCOE Sports Fest — App

Vite + React 19 SPA backed by a Cloudflare Worker API (Hono + Drizzle ORM on D1 + Better Auth), Convex for real-time match fixtures/scores only, and Sanity CMS for editorial media.

## Architecture

| Concern | Stack / Location | Notes |
|---|---|---|
| **Identity, sessions & rate limiting** | **Better Auth** (`1.7.x`) mounted at `/api/auth/*` ([`worker/auth.ts`](worker/auth.ts)) | Username (`PRN` / staff username) + email sign-in with public sign-up disabled (`disableSignUp: true`). `httpOnly` + `sameSite=lax` session cookies (7-day TTL) with **`cookieCache` disabled** (`cookieCache: { enabled: false }`) so password-change and admin `reset-login` session revocations take effect immediately against D1. Native **Cloudflare `ratelimits`** protects login **per-account** (keyed by account identifier rather than IP) so 500–600 students on shared campus Wi-Fi NAT never block classmates. Also provides WebCrypto **PBKDF2-SHA256** hashing ([`worker/password.ts`](worker/password.ts)) and RS256 JWT/JWKS (`/api/auth/token`, `/api/auth/jwks`). |
| **Worker API & validation** | **Hono** + **Zod v4** (`@hono/zod-validator`) ([`worker/index.ts`](worker/index.ts), [`worker/routes/`](worker/routes/)) | Single Cloudflare Worker (`wrangler.jsonc`) serves `/api/auth/*`, `/api/*`, and static SPA assets from `dist/`. All JSON payloads are validated via Zod v4 with uniform `400 { error }` responses. |
| **Students, teams & formats DB** | **Cloudflare D1** (`mlcoe-sports-fest`) via **Drizzle ORM** ([`worker/db/schema.ts`](worker/db/schema.ts), [`migrations/`](migrations/)) | Stores Better Auth tables (`user`, `session`, `account`, `verification`, `jwks`) alongside domain tables (`students`, `sport_formats`, `teams`, `team_members`, `join_requests`). |
| **Frontend state, forms & UI** | **React 19** + **TanStack Query v5** + **React Hook Form** + **Zod v4** + **Sonner** | Typed API client and cache keys in [`src/api/`](src/api/), shared form schemas in [`src/lib/schemas.ts`](src/lib/schemas.ts), branded toast notifications in [`src/components/Toaster.tsx`](src/components/Toaster.tsx), and route-level code splitting in [`src/App.tsx`](src/App.tsx). |
| **Live scores & fixtures** | **Convex** (`customJwt` RS256) ([`convex/fixtures.ts`](convex/fixtures.ts), [`convex/auth.config.ts`](convex/auth.config.ts)) | Only Convex table is `fixtures`. Public reads (`listPublicBySport`) are open; writes require a Better Auth RS256 JWT (`aud: "convex"`, verified via `${BETTER_AUTH_URL}/api/auth/jwks`) with a top-level `role` claim (`admin` = full CRUD, `scorer` = score updates only). Lazily scoped via [`FixturesProvider`](src/auth/convexAuth.tsx) to fixture routes only. |
| **Gallery & volunteers CMS** | **Sanity CMS** (embedded Studio at `/studio`) ([`src/sanity/`](src/sanity/)) | Editors publish gallery photos and volunteer profiles directly from `/studio` with no code changes. See [`SANITY.md`](SANITY.md) for one-time project & CORS setup. |
| **Motion & smooth scroll** | **GSAP** (`ScrollTrigger`) + **Lenis** ([`src/lib/motion.ts`](src/lib/motion.ts), [`src/lib/SmoothScrollProvider.tsx`](src/lib/SmoothScrollProvider.tsx)) | Lenis (`autoRaf: true`, `respectReducedMotion: true`) is route-scoped to public editorial pages (`/`, `/sport/:slug`, `/gallery`, `/volunteers`); dashboards (`/app/*`, `/admin/*`, `/login`, `/studio/*`) keep native scrolling. |

## Login, password hashing & launch-day capacity

Accounts are pre-provisioned by organisers before the fest — public registration is disabled.

1. **Two-door login (`/login`)**:
   - **Student door**: PRN (or registered college email) + common temporary password distributed by organisers.
   - **Admin door (`/login?role=admin`)**: organiser username (default `fest.admin`) + admin password.
   - Immediately after Better Auth signs the user in, the client fetches `GET /api/me` and rejects cross-portal logins (students cannot enter `/admin`; admins must use the Admin tab).
2. **PBKDF2-SHA256 password hashing & pre-hashed bulk provisioning**:
   - [`worker/password.ts`](worker/password.ts) hashes new passwords with WebCrypto **PBKDF2-SHA256** (`20,000` iterations, 16-byte random salt, 32-byte derived key, constant-time verification) stored as `pbkdf2_sha256$20000$<salt>$<key>`, while still verifying any previously stored hashes up to `100,000` iterations.
   - At `20,000` iterations, live sign-in uses ~2.5 ms CPU and `POST /api/me/change-password` (verify + re-hash) uses ~5 ms CPU — staying safely inside **Cloudflare Workers Free Plan's 10 ms CPU cap** (paired with per-account `ratelimits` of `20/60s` so online brute-forcing is blocked).
   - During bulk provisioning (`npm run provision` / `npm run seed`), [`scripts/student-data.mjs`](scripts/student-data.mjs) **pre-hashes every password locally in Node** (`hashPasswordNode`) and sends `passwordHash` / `precomputedHashes` in batches of 15 — requiring **0 ms of PBKDF2 CPU time inside the Worker** while importing 600+ students.
   - *(Optional extra headroom)* Upgrading to **Cloudflare Workers Paid ($5/month)** raises the per-request CPU cap from 10 ms → 30 s and daily limit from 100k/day → 10M/month if you want maximum safety margin on fest day.
3. **Forced password rotation & instant revocation**:
   - Provisioned students start with `students.must_change_password = 1`.
   - On first `/api/me`, the Worker resolves and links the Better Auth user to `students.auth_user_id` and records `claimed_at`.
   - While `must_change_password === 1`, `requireAuth({ passwordChanged: true })` blocks all team, branch, and admin endpoints with HTTP `403`, and `StudentGuard` / `AdminGuard` renders `<ForcePasswordChange />`.
   - Submitting a new password (10–128 chars) calls **`POST /api/me/change-password`**, which verifies the current password in constant time, derives the new PBKDF2-SHA256 hash, and runs an **atomic D1 batch (`db.batch`)** that updates `account.password`, revokes all other sessions for that user, and clears `students.must_change_password = 0`. Because `cookieCache` is disabled, revoked sessions fail immediately on the very next request.
4. **Server-side isolation & privacy**:
   - Branch isolation, captain-only roster/request actions, one-pending-join-request enforcement (`0002_join_requests_one_pending.sql`), atomic capacity guards on approvals, and phone/PRN/email redaction in peer responses (`publicSummary`) are enforced server-side in the Worker.
   - Signing out (`signOutGlobal`) terminates the Better Auth session and clears the entire TanStack Query cache so no student data lingers on shared college devices.

## Local development (macOS, Linux & Windows)

### 1. Prerequisites & fresh-machine setup

- **Node.js `>= 22.21.0`** (pinned in [`.nvmrc`](.nvmrc) and `package.json#engines`). Run `nvm use` inside `app/`.
- **Cloudflare account login** (needed for remote migrations/deploys on a shared Cloudflare account):
  ```bash
  npx wrangler login
  ```
- **Install dependencies & copy example env files**:

  **macOS / Linux (bash / zsh):**
  ```bash
  cd app
  npm install
  cp .dev.vars.example .dev.vars
  cp .env.example .env.local   # optional: only if connecting Convex or Sanity locally
  ```

  **Windows (PowerShell):**
  ```powershell
  cd app
  npm install
  Copy-Item .dev.vars.example .dev.vars
  Copy-Item .env.example .env.local   # optional: only if connecting Convex or Sanity locally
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

Optional frontend build-time variables live in `app/.env.local` (template in [`.env.example`](.env.example), git-ignored):
- `VITE_CONVEX_URL` — enables real-time fixtures on `/sport/:slug` and `/admin`
- `VITE_SANITY_PROJECT_ID` + `VITE_SANITY_DATASET=production` — enables Sanity CMS content and `/studio` (see [`SANITY.md`](SANITY.md))

> **WARNING — Local deploys bake local `VITE_*` variables into `dist/`:**
> Vite statically inlines every `VITE_*` variable from `app/.env*` and your shell at build time. If you run `npm run deploy` from a developer laptop, double-check that `app/.env.local` (and your shell environment) contain the **production** `VITE_CONVEX_URL` and `VITE_SANITY_*` values — never dev/staging URLs — or deploy via Cloudflare Workers Builds.

### 2. Migrate D1, run servers & seed/provision data

```bash
# Apply all D1 migrations to local D1
npm run db:migrate:local

# Terminal 1: Cloudflare Worker + local D1 on :8787
# (automatically creates dist/ on fresh clones so wrangler dev never crashes before first build)
npm run dev:worker

# Terminal 2: Vite SPA on :5173 (proxies /api -> :8787 with changeOrigin: false)
npm run dev
```

In a third terminal, populate local D1 + Better Auth logins using the deterministic 16-student multi-branch demo cohort (`CSE`, `AIML`, `IT`, `ENTC`) plus `fest.admin` and `fest.scorer`:

```bash
# Seed D1 rows + 12 sport formats (also provisions Better Auth accounts when passwords are in .dev.vars)
npm run seed -- --demo

# Explicit Better Auth + D1 provisioning (validates passwords; supports --dry-run, --force-reset, --start-batch N)
npm run provision -- --demo
```

> Omit `-- --demo` to load the real organiser cohort from `../student json/student_rollno_email.json` (and auto-loaded `students_by_branch.json`, or `STUDENT_FY_JSON`). Both `seed` and `provision` validate emails, reject duplicate emails across distinct PRNs, pre-hash passwords locally in Node, and retry transient network/5xx/429 errors automatically.

Demo credentials (with default `.dev.vars.example` values):
- **Student**: `2024BTCS001` (or `2024BTAI001`, `2024BTIT001`, `2024BTET001`) / `Mlcoe@2026!` (prompts for password rotation on first login)
- **Admin**: `fest.admin` / `Admin@Mlcoe2026!` (via `/login?role=admin`)
- **Scorer**: `fest.scorer` / `Admin@Mlcoe2026!`

### 3. Verify, test & build

Start the local Worker (`npm run dev:worker`, and run `npm run build` first if running Playwright E2E against `:8787`), then run:

```bash
npm run test:api     # Multi-account API, RS256 JWKS/JWT, RBAC, privacy & burst suite (self-cleaning)
npm run test:e2e     # Headless Chromium Playwright desktop + mobile E2E suite (cross-platform, self-cleaning)
npm run test:load    # 600-student bulk provision, thundering-herd, race-integrity & 200-req storm (self-cleaning)
npm run typecheck    # TypeScript SPA + Worker tsconfig typecheck
npm run lint         # oxlint across frontend and worker
npm run build        # Full typecheck (SPA + Worker) + production Vite bundle into dist/
```

*(For isolated offline smoke tests only, setting `ENVIRONMENT=development` and `ALLOW_DEV_AUTH=true` in `.dev.vars` enables an `x-dev-username` header bypass in [`worker/middleware/auth.ts`](worker/middleware/auth.ts). The middleware hard-blocks this whenever `ENVIRONMENT=production`.)*

## Production deployment checklist

> **Plan recommendation:** Enable **Cloudflare Workers Paid ($5/month)** before fest launch day so 500–600 concurrent logins, forced password rotations, and team-formation bursts never hit the 10 ms Free-tier CPU cap.

Run these steps in order for a fresh production release or migration:

1. **Authenticate Wrangler** on the shared Cloudflare account:
   ```bash
   npx wrangler login
   ```
2. **Apply remote D1 migrations** (creates Better Auth tables + indexes without dropping existing rows):
   ```bash
   npm run db:migrate:remote
   ```
3. **Set Cloudflare Worker secrets** on `mlcoe-sports-fest`:
   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET            # 32+ char random secret
   npx wrangler secret put BETTER_AUTH_URL               # e.g. https://sports.mlcoe.edu (no trailing slash)
   npx wrangler secret put SEED_TOKEN                    # random token for /api/admin/seed & /api/admin/reset-login
   npx wrangler secret put SPORTS_STUDENT_TEMP_PASSWORD  # common student temporary password (min 8 chars)
   npx wrangler secret put ADMIN_PASSWORD                # organiser admin password (min 8 chars)
   # Optional (defaults to ADMIN_PASSWORD):
   npx wrangler secret put SCORER_PASSWORD
   ```
4. **Verify Vite build variables** before building (`VITE_CONVEX_URL`, `VITE_SANITY_PROJECT_ID`, `VITE_SANITY_DATASET=production`). Remember that running `npm run deploy` locally compiles your local `.env.local` / shell `VITE_*` values directly into `dist/`.
5. **Lint, typecheck, build, and deploy the Worker + SPA**:
   ```bash
   npm run deploy   # runs `npm run lint && npm run build && wrangler deploy`
   ```
   Verify `GET https://<your-domain>/api/health` returns `{"ok":true}` and `GET https://<your-domain>/api/auth/jwks` returns the RS256 JWKS document.
6. **Configure Convex `BETTER_AUTH_URL` for RS256 JWKS verification and deploy**:
   ```bash
   npx convex env set BETTER_AUTH_URL https://<your-domain>
   npx convex deploy
   ```
   `BETTER_AUTH_URL` in Convex **must exactly match** the Worker's `BETTER_AUTH_URL` (no trailing slash) so Convex validates both the `iss` claim and `${BETTER_AUTH_URL}/api/auth/jwks`.
7. **Configure Sanity CORS origins** (if using Sanity CMS / `/studio`): see [`SANITY.md`](SANITY.md) — add `https://<your-domain>` with **Allow credentials** checked.
8. **Provision EVERY student & staff account into production** (unlimited users; idempotent; pre-hashes PBKDF2 locally in Node in batches of 15 with retry + `--start-batch N` resume support):
   ```bash
   # Always validate JSON emails/PRNs first (fails loud on malformed or duplicate emails)
   npm run provision -- --dry-run

   # Option A: Provision directly from the college student JSON files (SY + FY)
   SEED_TOKEN=<same-as-secret> \
   SPORTS_STUDENT_TEMP_PASSWORD=<same-as-secret> \
   ADMIN_PASSWORD=<same-as-secret> \
   npm run provision -- --api-base https://<your-domain>
   # Resume after an interruption: add `--start-batch <N>` (or load env via `--env-file <path>`)

   # Option B: Provision Better Auth logins for EVERY student ALREADY seeded in remote D1 (cursor-paginated)
   SEED_TOKEN=<same-as-secret> \
   SPORTS_STUDENT_TEMP_PASSWORD=<same-as-secret> \
   ADMIN_PASSWORD=<same-as-secret> \
   npm run provision -- --from-d1 --api-base https://<your-domain>
   ```
9. **Post-deploy smoke check**:
   - Sign in as a test student with the temporary password → confirm `<ForcePasswordChange />` appears and `POST /api/me/change-password` unlocks `/app`.
   - Sign in as `fest.admin` via `/login?role=admin` → confirm `/admin` loads D1 stats and Convex fixture mutations succeed.

## Scripts & admin recovery endpoints

- `npm run seed` ([`scripts/seed.mjs`](scripts/seed.mjs)) — idempotent D1 seed of students, staff (`fest.admin`, `fest.scorer`), and 12 sport formats via `POST /api/admin/seed` (`--demo`, `--dry-run`, `--start-batch N`, `--api-base`/`--url`, `--env-file`).
- `npm run provision` ([`scripts/provision.mjs`](scripts/provision.mjs)) — idempotent Better Auth + D1 provisioning with client-side PBKDF2 pre-hashing via `POST /api/admin/seed` or cursor-paginated `POST /api/admin/provision-existing` (`--from-d1`, `--demo`, `--dry-run`, `--force-reset`, `--start-batch N`, `--api-base`/`--url`, `--env-file`).
- `npm run test:api` ([`scripts/test-multi-account.mjs`](scripts/test-multi-account.mjs)) — end-to-end multi-account API, RS256 JWKS/JWT, RBAC, privacy, and concurrent burst test suite.
- `npm run test:e2e` ([`scripts/test-browser-e2e.mjs`](scripts/test-browser-e2e.mjs)) — cross-platform headless Chromium Playwright desktop + mobile E2E suite (loads local `.dev.vars`, deletes created E2E teams and resets rotated demo logins on exit so back-to-back runs stay idempotent).
- `npm run test:load` ([`scripts/test-600-load.mjs`](scripts/test-600-load.mjs)) — 600-student launch-day stress suite (bulk provisioning across 8 branches, 100+100 public burst + ETag check, 60-student concurrent login & forced password rotation wave, double-click / solo / capacity-overflow approval race gauntlet, 200-request read storm, and automatic local D1 self-cleanup).
- `POST /api/admin/reset-login` (requires `x-seed-token` header, verified in constant time) — resets a student's Better Auth password back to the temporary password, revokes active sessions immediately, and re-enables `must_change_password = 1`. Refuses if the student has already rotated their password unless `{ "prn": "...", "force": true }` is explicitly sent.
