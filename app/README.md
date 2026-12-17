# MLCOE Sports Fest — app

Vite + React SPA. Backends are split by job:

| Concern | Where | Notes |
|---|---|---|
| Identity / login | **Clerk** | Students: username = PRN + common temporary password, forced password change on first login. Admins: organiser username + password. |
| Students, teams, join requests, sport formats | **Cloudflare D1** (`mlcoe-sports-fest`) via the Worker API in [`worker/`](worker/index.ts) | Same deployment as the site: `wrangler.jsonc` serves `/api/*` from the Worker and everything else from `dist/` assets. |
| Live scores / fixtures | **Convex** ([`convex/fixtures.ts`](convex/fixtures.ts)) | The only Convex table left is `fixtures`. Public reads are open; writes require a Clerk token whose `role` claim is `admin`/`scorer`. |
| Gallery photos + volunteers page | **Sanity CMS** (embedded Studio at `/studio`) | Editors publish photos/people in the dashboard — no code changes. One-time Project ID connection: see [`SANITY.md`](SANITY.md). |

## Login flow

1. Student enters PRN + the common temporary password (handed out by organisers).
2. First `/api/me` call links the Clerk identity to the seeded D1 student row
   and sets `must_change_password = 1`.
3. The app blocks everything behind a "set your own password" screen
   (Clerk verifies the temporary password on change; the Worker then clears
   the flag — only after Clerk's record shows the change).
4. Branch isolation, captain-only decisions, phone-number privacy etc. are
   enforced server-side in the Worker, mirroring the old Convex behaviour.

## Local development

```bash
npm install
npm run dev:worker   # Worker + local D1 on :8787 (second terminal)
npm run dev          # Vite on :5173, proxies /api -> :8787
```

`wrangler dev` reads `.dev.vars` (copy `.dev.vars.example`). For offline API
smoke tests without Clerk keys, set `ENVIRONMENT=development` and
`ALLOW_DEV_AUTH=true` locally only — requests can then send
`x-dev-username: <PRN or admin username>` instead of a Clerk JWT.
Never enable that in production.

Seed local D1 (253 students + admin + 12 sport formats):

```bash
SEED_TOKEN=local-test-token npm run seed   # Worker SEED_TOKEN must match .dev.vars
```

## Go-live checklist (one time, in order)

1. **Clerk** (Dashboard app already selected for this project):
   - Enable **Username** + **Password** as sign-in/sign-up identifiers.
   - Create a JWT template named **`convex`** with a `role` claim:
     `"role": "{{user.public_metadata.role}}"`.
   - From your terminal: `npx -y clerk@latest auth login`, then
     `npx -y clerk@latest env pull` (writes `VITE_CLERK_PUBLISHABLE_KEY` /
     `CLERK_SECRET_KEY` to `app/.env.local` — never commit that file).
2. **Convex**: set the issuer (your Clerk Frontend API URL from the Dashboard,
   e.g. `https://<...>.clerk.accounts.dev`) and deploy the slimmed schema:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN <frontend-api-url>
   npx convex deploy        # regenerates _generated, drops old tables/functions
   ```
3. **Cloudflare secrets** (Worker `mlcoe-sports-fest`):
   ```bash
   npx wrangler secret put CLERK_SECRET_KEY
   npx wrangler secret put CLERK_PUBLISHABLE_KEY
   npx wrangler secret put SEED_TOKEN   # random value; remove later if desired
   ```
   Remote D1 (`mlcoe-sports-fest`) is already created + migrated
   ([`migrations/`](migrations/)); re-apply after schema changes with
   `npx wrangler d1 migrations apply mlcoe-sports-fest --remote`.
4. **Provision students** (remote Worker must be deployed first — step 5 — or
   run against a local Worker for a rehearsal):
   ```bash
   API_BASE=https://mlcoe-sports-fest.<account>.workers.dev \
   SEED_TOKEN=<same as secret> \
   SPORTS_STUDENT_TEMP_PASSWORD=<common temporary password> \
   ADMIN_PASSWORD=<admin password> \
   npm run provision
   ```
   This creates Clerk users (username = PRN, `publicMetadata.role`) and the
   matching D1 rows. Re-running is safe (existing users/rows are reused).
5. **Deploy**:
   ```bash
   npm run deploy   # vite build + wrangler deploy
   ```

## Scripts

- `npm run seed` — idempotent D1 seed from `../student json/student_rollno_email.json`
- `npm run provision` — Clerk users + D1 rows, linked (`--dry-run` to preview)
- `POST /api/admin/reset-login` (seed-token) — free a stuck student's login
  (refuses once they have set their own password), deletes their Clerk user
