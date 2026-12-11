# MLCOE Sports Fest — Registration website

> **For teammates picking this up:** the real app lives in [`app/`](app/) —
> React + Vite + TypeScript frontend (landing, login, student dashboard,
> admin portal; mock data, no backend yet). Run it with:
>
> ```sh
> cd app && npm install && npm run dev
> ```
>
> Start with [PLAN.md](PLAN.md) — stack decisions, data model, phased build
> plan and the Supabase backend plan are all there. `DESIGN.md` (Miro) and
> `nike/DESIGN.md` are the reference design systems we stole from.
> The loose `index.html` / `styles.css` / `main.js` at this root are the
> earlier static hero prototype (kept for reference).

Hero section built from the GrowthX Offcampus reference language
over an animated WebGL sky from [23rd.dev · Shader Sky](https://www.23rd.dev/docs/components/shader-sky).

## Run it

```sh
python3 -m http.server 4173 --bind 127.0.0.1
# open http://127.0.0.1:4173/
```

No build step, no dependencies. Google Fonts loads from CDN.

## What's here

| File | Purpose |
| --- | --- |
| `index.html` | Hero (nav, centre title + Register button, side cards), sports marquee, registration stub |
| `styles.css` | All styling + responsive breakpoints + motion rules |
| `main.js` | Shader init, starfield, pointer parallax, Pause/Play motion toggle |
| `shader-sky.js` | Shader Sky engine adapted from the 23rd.dev vanilla TS source (`registry/shader-sky/shader-sky-vanilla.ts`), types stripped via esbuild |

## Hero details

- **Background:** volumetric drifting clouds (light theme locked), CSS gradient fallback if WebGL is unavailable.
- **Centre:** "MLCI SPORTS" + italic "Registration" with an OPEN pill, sub-copy, primary **Register Now** button, info pills.
- **Sides:** hand-drawn SVG sticker cards — Kabaddi (left), Football (left, lower), Cricket (right) — plus floating trophy/football badges and twinkling stars. Cards float gently and parallax with the pointer (depth-weighted).
- **Motion:** ambient loops only run without `prefers-reduced-motion`; a visible **Pause motion** toggle stills the sky, cards, stars and marquee in place. Reduced-motion visitors start static and can opt in.
- **Responsive:** ≤980px the side cards drop into a row under the copy; ≤640px buttons stack full-width. Verified by screenshot at 1440px, 780px and 500px widths (Brave headless; a true 390px shot is blocked by Brave's minimum window width cropping, but all sizing is vw-based so it scales down proportionally).

## Credits / licence note

The sky shader is adapted from 23rd.dev's Shader Sky. That repo had **no LICENSE file** when checked — the page footer credits it; confirm the terms with the author before production/commercial use.

## Next step — inputs needed from the fest team

1. Final sports list (cricket / football / kabaddi confirmed? anything else?)
2. Event dates + venue (fills the "dropping soon" pill)
3. Team size + fee per sport, and the registration last date
4. Form fields (captain name, phone, college, player list?)
5. Where submissions should land — spreadsheet, email, or a database?
