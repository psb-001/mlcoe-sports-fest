# Sanity CMS — Gallery & Volunteers dashboard

**Editors never touch code.** Photos for `/gallery` and people for
`/volunteers` are managed in Sanity Studio at **`/studio`** on this
site's own domain. Add a photo or a volunteer there, press
**Publish**, and it appears on the website (usually within a minute —
Sanity's CDN may take a moment to refresh).

| Page | Sanity document | Fields the editor fills |
|---|---|---|
| `/gallery` | **Gallery photo** | Caption, Photo, Sport, Year, Display order |
| `/volunteers` | **Volunteer / crew member** | Name, Group (Principal / Sports coordinator / Student volunteer), Role, Photo, Phone (students only, optional), Display order |

Drafts are never shown on the website — only **published** documents
(`perspective: 'published'` in [`src/sanity/client.ts`](src/sanity/client.ts)).
Videos are not part of this setup — the gallery is photos only for now.

## One-time connection (only step that needs a human — ~5 minutes)

The wiring is already in the code; it just needs your Sanity project.

1. Go to **sanity.io/manage** → create a project (e.g. "MLCOE Sports
   Fest") if you haven't already → open **API** settings and copy the
   **Project ID**.
2. In the same project go to **Datasets** → `production` → set
   privacy to **Public**. (The website reads published content without
   a token; never put a Sanity token in frontend code.)
3. **Add CORS origins (required for `/studio`):** go to
   **sanity.io/manage** → **API** → **CORS origins** → click
   **Add CORS origin** and add each origin where `/studio` will run,
   with **Allow credentials** checked:
   - Production domain: `https://<your-domain>` (e.g. `https://sports.mlcoe.edu`) — **Allow credentials** checked
   - Local Vite dev: `http://localhost:5173` — **Allow credentials** checked
   - Local Worker preview (optional): `http://localhost:8787` — **Allow credentials** checked
4. Add the values:
   - Local dev: in `app/.env.local` (copy from `app/.env.example`)
     ```
     VITE_SANITY_PROJECT_ID=<your-project-id>
     VITE_SANITY_DATASET=production
     ```
   - Production: set the same two variables in the Cloudflare build
     environment (Workers Builds → Settings → Build variables), then
     redeploy (`npm run deploy`). Vite bakes env vars in at build time.
5. Visit **`/studio`** and sign in with your Sanity account. Invite
   other editors under **Members** in sanity.io/manage.

Until step 4 is done, `/studio` shows these instructions and the
pages keep their current fallback state (gallery "coming soon"
poster wall; the sample student-volunteer list). **That fallback is
temporary by design** — the moment Sanity is connected, published CMS
content replaces it entirely (an empty CMS shows honest
"Names dropping soon" states instead of sample names).

## Day-to-day (editors)

1. Open `/studio`, sign in.
2. **Gallery photo → New**: upload the photo (drag the edges/hotspot
   to choose the crop), write a caption, pick the sport + year →
   **Publish**.
3. **Volunteer / crew member → New**: name, group, role; add a photo
   (optional — initials are shown otherwise) and a phone number for
   student volunteers only if they agree to publish it →
   **Publish**.
4. To remove someone/photo: **Delete** the document. Take something
   down temporarily: **Unpublish**. Order with the "Display order"
   number (lower = first).

## Privacy note — phone numbers

A student volunteer's phone, if filled in, is **public on the
website** (same as it was in the old hardcoded list). Leave the field
blank unless the volunteer has agreed to publish their number.

## Troubleshooting

- **Photo/volunteer not showing?** Check you pressed Publish (not just
  saved a draft), then wait ~1 minute for the CDN.
- **Nothing from Sanity shows at all?** Confirm
  `VITE_SANITY_PROJECT_ID` is set where the site was *built*
  (`.env.local` locally; Cloudflare build variables in production)
  and redeploy — changing env vars needs a rebuild.
- **Fetches fail with 403?** The dataset is probably still Private —
  set it to Public (step 2 above).
- **`/studio` fails to sign in or shows a CORS error?** Confirm your
  exact site origin (`https://<your-domain>` and/or `http://localhost:5173`)
  is added under **sanity.io/manage → API → CORS origins** with
  **Allow credentials** checked (step 3 above).
- **`/studio` shows "not connected yet"?** Same env-var cause as
  above; the Studio component only renders once a Project ID exists.

## Code map

- [`src/sanity/client.ts`](src/sanity/client.ts) — client + GROQ
  queries (`fetchGalleryPhotos`, `fetchVolunteers`) + image URLs.
- [`src/sanity/schemaTypes.ts`](src/sanity/schemaTypes.ts) — the
  dashboard forms above. Field names must match the queries.
- [`src/sanity/studioConfig.ts`](src/sanity/studioConfig.ts) +
  [`src/pages/Studio.tsx`](src/pages/Studio.tsx) — embedded Studio
  at `/studio` (lazy-loaded chunk; visitors never download it).
- Consumers: [`src/pages/Gallery.tsx`](src/pages/Gallery.tsx),
  [`src/pages/Volunteers.tsx`](src/pages/Volunteers.tsx).
