# MLCI Sports Fest - Tech Stack & Product Plan (v2)

Status: **planning only - nothing built yet.** v2 supersedes v1: the site is
not a static one-pager anymore, it's a login-gated app (pre-registered
students, team discovery, admin portal). Locked v1 items kept: GSAP + Lenis
animation, light day sky, polished-but-light motion.
**Backend locked 2026-12-11: Supabase** (no profile photos - free tier
500 MB DB + 1 GB files is ~100× this app's data; Neon storage win is moot).

## The product (as briefed)

1. **Public landing** - hero/sports/schedule to look at. **Login button only -
   there is no sign-up.** Students from other colleges simply have no account.
2. **Pre-registered students** - organisers seed accounts (name, college email,
   branch, phone) before the fest. Student logs in with email + password,
   first login forces a password change.
3. **Student dashboard**
   - Profile: name, branch, **phone number** (editable).
   - **Teams forming in my branch**: feed filtered by the student's branch
     (+ sport filter) - who's captaining a team, slots filled/needed, members.
   - **Create a team**: pick sport/format - Cricket XI, Football, Kabaddi,
     Badminton doubles (duo), singles etc. (sizes live in a formats config).
   - **"I want to join"**: one tap sends a join request; the captain sees the
     student's name + phone and approves/rejects. Full teams close automatically.
   - **My Teams**: teams I captain (inbox of requests) + teams I joined.
4. **Admin portal** (organisers/volunteers only, separate route + role guard):
   every student (search/filter by branch), every team, every join request,
   CSV export, CSV bulk-seed of new students, edit/remove anything, counts.

## Stack v2

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | **React + Vite + TypeScript** | Dashboards/auth/routing are stateful app territory - vanilla would hurt; React is also what the team can hire/help with |
| Routing | react-router-dom (`/`, `/login`, `/app`, `/admin`) | Simple, proven; protected-route wrapper per role |
| Animation | **GSAP ≥3.13** (ScrollTrigger + SplitText) **+ Lenis** | Landing-page only (hero timeline, scroll reveals). Dashboard/admin stay calm & fast - Lenis unmounts there |
| Sky/WebGL | existing `shader-sky.js` engine in hero component | Already visibility-paused + DPR-capped; destroy on route leave |
| Styling | custom CSS design tokens (ported) | Palette below (Astra-reviewed); no Tailwind churn |
| Backend | **Supabase** (locked) | Login-only pre-seeded auth, branch RLS, SQL/CSV for admins (see shoot-out) |
| Deploy | Vercel / Netlify / Cloudflare Pages (SPA) | Needs rewrite rule so `/app`, `/admin` deep-link correctly |

## Colour palette - "Ember & Marigold" (warm; supersedes Pitch & Floodlight)

Warm-first palette (user-directed): flame + marigold trigger energy,
urgency and festivity; warm browns/bone feel grounded and collegiate -
the opposite of cold SaaS blue/purple. Flat colour-blocking only - the
**only** gradient is the dawn shader sky (match-day sunrise).

| Token (Brand var name kept) | Hex | Job |
| --- | --- | --- |
| Pitch Ink → Ember Ink | `#1C1C1E` | Text, borders, sidebar (Miro primary near-black; warmth carried by Bone/Flame/Canary) |
| Bone → Warm Bone | `#FBF1DE` | Page background; cards `#FFF9EF` |
| Signal Orange → Flame | `#F2542D` | **Only** loud accent - primary CTA (ink text, ~5.2:1) |
| Volt → Marigold | `#F5B841` | Sparing highlights: OPEN pill, stars (ink text) |
| Muted text | `#7A5C48` | Secondary text on Bone (~5.7:1) |
| Dawn sky zenith → horizon | `#3E5F7A` → `#F7C59F` | Shader dawn sky (mid `#C97B5A`, cloud `#FFF1DC`, shade `#D9A679`) |
| Sport tints | gold `#E5C878` · peach `#FFCFA3` · clay `#F2B28C` · butter `#F7E3B0` | Per-sport identity; tint stays constant when status changes |
| Success / Warning / Danger | `#007D48` (Nike) / text `#8A5A00` on `#FFF1CF` / `#D30005` (Nike Sale) | Status semantics (warning pair ~6.5:1) |

Astra caveats baked in:

- **Hero title contrast:** white is ~6.7:1 on the dawn zenith but drops to
  ~1.6:1 on the peach horizon/warm cloud → keep the local scrim behind the
  headline (≥3:1 for large type at every breakpoint).
- **Marigold progress fills** are weak on white → progress uses Success
  green on a warm track; marigold fills always need a dark track/outline.
- **Anti-template rule:** stars, tilted cards and hard shadows live on the
  **public hero only**. Dashboard/admin stay flat and calm - identity comes
  from real branch names, fixtures and roster counts, not decoration.
- **Status ≠ colour alone:** every status pill pairs an icon + label
  (Pending = clock, Approved = check, Declined = cross) - volt vs amber
  must never be the only signal.

## Typography (Figma guide defaults, mapped to our fonts)

Scale specimen lives on the OpenPencil **Brand** page (frame B3). One job
per size - no ad-hoc sizes in build:

| Token | Font | Size | Use |
| --- | --- | --- | --- |
| Display | Bricolage Grotesque 800 | 96 desktop / 44 mobile, lh 0.95 | Hero title only |
| Script accent | Crimson Pro italic 700 | 56 / 32 | Short accent words only ("Registration") |
| H1 | Bricolage 800 | 36 | Screen titles (Dashboard, Login) |
| H2 | Bricolage 800 | 44 landing / 28 mobile | Section headings |
| H3 | Bricolage 800 | 20–22 | Card/team titles |
| Body | Outfit 400 | **16 (1em baseline)**, lh 1.5 | Paragraphs, form text |
| Small/meta | Outfit 400–600 | 13–14 | Captions, secondary info - never paragraphs |
| Eyebrow | Outfit 800 | 11–13, ALL CAPS + tracking | Section labels only |

Rules: size does the hierarchy (not more colours); left-align long copy,
centre only hero/short lines; line length 45–75 chars; ≤3 weights per
family (Outfit 400/600/800); contrast ≥4.5:1 regular / ≥3:1 large; layout
must survive 200% text resize. Wireframes are **mid-fi**: real labels and
content (no lorem ipsum), one goal per screen, flows connected + annotated
(flow map on OpenPencil Page 1, goal stickies beside D01/D04/D06/D08).

## Stolen goods - Miro × Nike (merged into Brand, v4)

Reference files in repo root: `DESIGN.md` (Miro) and `nike/DESIGN.md`
(installed via `npx getdesign@latest add <brand>`). We steal tokens,
spacing and patterns only - proprietary fonts (Roobert, Futura/Helvetica
Now), logos and copy stay theirs; Bricolage/Outfit/Crimson remain our faces.

**From Miro:** Canary `#FFD02F` (now the `Volt` variable value) + Deep
`#FCB900`, Surface Yellow `#FFF8E0`, Ink Deep `#050038`, Hairline `#E0E2E8`;
pill buttons; sticky-note tint logic (→ our per-sport tints); 4pt spacing
scale, sections 64/96px; display negative tracking (−2px @ 96px).
**From Nike:** monochrome discipline (black/white first, colour = signal);
black pill CTA 48px (sampled in board B4); uppercase display at lh 0.9;
tight 8px-grid cards; Sale Red `#D30005` reserved for urgent only;
Soft Cloud `#F5F5F5`. New tokens appended to the OpenPencil `Brand`
collection (★ on board B4); Volt recolored to Canary everywhere bound.
**Kept ours:** Ember Ink/Warm Bone warmth, Flame CTA energy on warm
surfaces, dawn sky + headline scrim, sticker borders on hero only.
Board: OpenPencil Brand page frame B4. Phase 1 build must apply display
tracking −2px and the black-pill primary where the board shows it.

## Backend shoot-out (free tiers verified Dec 2026 pricing pages)

Storage reality check first: this app's data is **tiny**. Even 10,000 student
profiles + teams + join requests ≈ tens of MB. Storage only matters if we
store per-student photos/files - flag if that's wanted.

|  | Supabase (Free) | Convex (Free) | Neon (Free) |
| --- | --- | --- | --- |
| Database | 500 MB Postgres | 0.5 GB documents | 1 GB Postgres / project |
| File storage | 1 GB | 1 GB | **5 GB object / project** |
| Auth MAU | 50,000 | included | 60,000 (Better Auth) |
| Pre-seeded login-only users | ✅ Admin API creates users, sign-ups can be disabled - built for exactly this | ⚠️ Doable via Convex Auth custom flows, less turnkey | ⚠️ Better Auth is capable but newest/least battle-tested here |
| Branch-isolated visibility | ✅ Postgres RLS policies per branch/role | ✅ Reactive queries + args validation | ⚠️ You write the API/RLS layer yourself |
| Live team feed | Realtime included (200 conns free) | ✅✅ Reactive by default - list updates itself | Realtime in beta |
| Admin exports/queries | ✅ SQL + CSV trivially | Code it as a function | ✅ SQL trivially |
| Catch | Free projects **pause after 1 week idle** (ping weekly during fest prep) | No SQL; vendor lock-in; overages per-call after free caps | Most assembly: DB + auth + Data API/Functions are separate pieces to wire |

**Decision: Supabase (locked).** It fits the brief best - pre-seeded
email/password accounts with public sign-up off, a `role` for admin,
RLS so students only see teams in their branch, and CSV-friendly SQL for
organisers. Neon wins the storage trophy (5 GB) but with no profile photos
storage isn't the constraint; Convex was the runner-up if a live-updating
team feed mattered more than SQL.

## Data model

```
profiles        id (auth uuid) · name · email · branch · phone · roll_no?
                role: student | admin · must_change_password bool
sports/formats  code · label · squad_size · kind: team | duo | single   (config, seeded)
teams           id · sport · format · name · branch (= captain's)
                captain_id → profiles · status: forming | full | closed · created_at
team_members    team_id · student_id · is_captain · joined_at   (unique pair)
join_requests   id · team_id · student_id · status: pending|approved|rejected
                created_at   (one pending per student+team)
```

Team-size rules live in `sports/formats` - Cricket XI, Football 11, Kabaddi
7 (+subs as format note), Badminton doubles = 2. **Singles** (badminton
singles etc.) are stored as one-person teams: `squad_size = 1`, captain
auto-added as sole member, status `confirmed` immediately - same tables and
admin lists, no separate entries table to keep in sync.

## Auth flow (login-only)

1. Organisers run a one-off **seed script** (service key, server-side only,
   never shipped to the browser): CSV → auth users with temp passwords +
   profile rows. Admins seeded the same way with `role = admin`.
2. `/login` is the only door. No sign-up route exists in the app at all.
3. First login → forced password change. Enforcement is server-side, not
   just a UI redirect: while `must_change_password` is set, RLS only lets the
   student reach the change-password screen + own profile; a trusted RPC
   clears the flag after `auth.updateUser` succeeds.
4. **Temp-password delivery is NOT email** - Supabase free SMTP only sends to
   project-team addresses. Organisers hand out temp passwords in person
   (fest/reg desk slips); forgotten password = admin resets to a fresh temp
   password in the portal. Seed imports are resumable/idempotent (skip
   existing emails, log created vs failed) so a crashed CSV run can re-run.
5. Phone editable in profile. Optional second wall: college-domain allowlist.

## Roster integrity (external review, GPT-6.2)

Join approvals run as **one Postgres transaction** (RPC): lock the team row,
re-check capacity, insert membership, update request + team status
(auto-`full` at squad size) atomically. Admin edits go through the same
functions - no path can overfill a roster. Unique (team, student) +
one-pending-request constraints are the backstop.

## Privacy rules for phone numbers & roles

- Students read their **own** profile fully; other students see only
  name + branch (via a public profile view **without** phone/email).
- A join request's phone is visible **only** to that team's captain and
  admins (RLS on `join_requests`).
- Protected columns (`role`, `branch`, `must_change_password`, `email`) are
  not client-writable - column privileges/trigger; students can edit only
  `name` + `phone`. Role/branch changes are admin/service-side only.

## GSAP + Lenis (landing only)

```ts
// mounted only on the landing route
const lenis = new Lenis({ anchors: true });
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
```

Hero load timeline (SplitText title stagger, cards fly in), scroll reveals on
landing sections, `quickTo` parallax. Dashboard/admin: no Lenis, minimal
motion - it's a tool, keep it snappy. GSAP effects cleaned up on unmount
(`gsap.context` / `useGSAP`-style pattern).

## Phases

1. **Scaffold** - Vite React TS + router + GSAP + Lenis; landing ported 1:1 with sky.
2. **Auth core** - backend project, schema + RLS, seed script, `/login`, guards, profile.
3. **Student dashboard** - branch team feed, create team, join requests, captain inbox.
4. **Admin portal** - students/teams/requests management, CSV in/out, stats.
5. **Polish + ship** - a11y (labels, focus, reduced motion), perf, SPA deploy,
   Supabase keep-alive ping if on free tier.

## Rules baked in

- Nested scrollables (modals, request lists) get `data-lenis-prevent` on landing.
- `ScrollTrigger.refresh()` after fonts load; landing-only anyway.
- Service-role key (seeding) lives only in the seed script env - never client code.
- Licence watch: GSAP free ≥3.13 · Lenis MIT · Shader Sky upstream had no
  LICENSE - confirm with 23rd.dev before public launch.
- Roster writes (join/approve/admin edit) go through transactional RPCs only.
- Client can never write `role` / `branch` / `must_change_password`.

## Still needed from the fest team

Fest dates/venue · final sports + formats + squad sizes · branch list ·
student CSV (name/email/branch/phone) · who the admins are · backend pick below.
