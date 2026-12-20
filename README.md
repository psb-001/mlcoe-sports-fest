# MLCOE Sports Fest — Registration & Matchday Platform

Production web application for the MLCOE college sports fest (designed for 500–600 concurrent students), located in [`app/`](app/).

## Architecture

| Layer | Technology | Responsibility |
| --- | --- | --- |
| **Core Backend & Auth** | **Cloudflare Workers** + **Hono** + **Drizzle ORM** + **Cloudflare D1** + **Better Auth** + **Zod v4** | Student/staff login (PRN or email), sessions, forced first-login password rotation, student directory, sport formats, branch-isolated teams, rosters, race-safe join requests, privacy redaction, and admin portal/recovery APIs (`/api/auth/*`, `/api/*`). |
| **Frontend SPA** | **React 19** + **Vite** + **TypeScript** + **TanStack Query v5** + **React Hook Form** + **GSAP** / **Lenis** | Public landing & sport rule pages, two-door login (`/login`), student team-formation dashboard (`/app`), and organiser admin portal (`/admin`). |
| **Live Scores (only)** | **Convex** (`customJwt` RS256 via Better Auth JWKS) | Realtime match schedule & live scores (`fixtures` table only) on `/sport/:slug` and `/admin`. |
| **Editorial Media** | **Sanity CMS** (embedded Studio at `/studio`) | Gallery photos (`/gallery`) and volunteer profiles (`/volunteers`), editable without code deployments. |

## Quick Start

Everything you need to run locally, provision students, run API / E2E / 600-student load tests, and deploy to Cloudflare is documented in:

- **[`app/README.md`](app/README.md)** — cross-platform setup (macOS/Linux + Windows PowerShell), local dev, 600-student provisioning, test suites (`test:api`, `test:e2e`, `test:load`), and production deployment checklist.
- **[`app/SANITY.md`](app/SANITY.md)** — one-time Sanity CMS setup (project ID, public dataset, CORS origins with Allow credentials) and editor workflow for `/studio`.

```sh
cd app
nvm use             # Node >= 22.21.0 (see app/.nvmrc)
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev:worker  # Terminal 1: Cloudflare Worker + local D1 on :8787
npm run dev         # Terminal 2: Vite SPA on :5173
```

## Repo Layout

| Path | Contents |
| --- | --- |
| `app/` | Production Cloudflare Worker + React 19 SPA + Drizzle D1 migrations + Convex `fixtures` + Sanity Studio + provisioning & load-test scripts. |
| `index.html`, `styles.css`, `main.js`, `shader-sky.js` | Archived early static hero prototype kept for visual reference only (the live app is entirely inside `app/`). |

### Credits / Licence Note

The landing page sky shader is adapted from [23rd.dev · Shader Sky](https://www.23rd.dev/docs/components/shader-sky) (credited in the site footer; verify licence terms if repurposing commercially).
