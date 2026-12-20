# 3D globe view — design

Date: 2026-12-19
Status: approved in conversation, pending spec review

## Goal

A photo-real 3D Earth floating in space that people can spin and click to pick a country to visit. It appears in two places:

1. **The landing screen (`/`)** — a cinematic globe rendered with Three.js.
2. **A fifth map mode in `/explore`** — "Globe", rendered with MapLibre's built-in globe projection, next to Classic, Terrain, Illustrated and Cartoon.

## Decisions

| Topic | Decision |
|---|---|
| Placement | Landing screen and a selectable map mode |
| Surface | Photo-real NASA Blue Marble imagery (no country names drawn on the imagery) |
| Click on a live country | Spin stops; a card shows name, place count, cover photo and an **Explore** button; flying in happens only after Explore |
| Click on another country | Same card, "Coming soon", no Explore button. Live countries glow so availability is visible |
| Continents | No separate continent step — countries only |
| Spin | Slow auto-spin; pauses on touch/drag; resumes after 10 s idle; off when the user prefers reduced motion |
| Engine | Hybrid: Three.js (react-three-fiber) on `/`, MapLibre globe in `/explore` |
| Existing landing photo grid | Kept, moved below the globe |

## Landing globe (`/`)

- Full-viewport globe on a starfield. ATLAS wordmark, the "Explore the world · Plan your journey" line, **Plan a trip**, **Explore the map** and **Continue trip** sit as an overlay. The existing photo grid and copy move below the fold.
- `src/components/globe/landing-globe.tsx` (client component, loaded with `next/dynamic`, `ssr: false`):
  - Earth sphere with the Blue Marble day texture, directional sun lighting, an ocean specular mask and a slowly drifting cloud layer.
  - Atmosphere glow (Fresnel rim shader).
  - Background sphere with a starfield and a faint Milky Way band.
  - Country outlines from the world outline file drawn as thin lines on the sphere; live countries glow (brighter outline and a soft fill).
  - Drag to rotate (with inertia), pinch/scroll to zoom within limits.
- Until the globe has loaded, a static Earth image (from the same texture) shows in its place, so the hero is never empty.
- Clicking a country opens the country card. **Explore** navigates to `/explore?country=XX` (the existing deep link).

## Globe map mode (`/explore`)

- `MapMode` in `src/lib/maps/style.ts` gains `"globe"`; `map-mode-switch.tsx` gets a "Globe" option.
- The style uses MapLibre's globe projection, NASA GIBS Blue Marble raster tiles (public, no key), the atmosphere/sky settings, and a transparent background so the shared starfield (a CSS/canvas layer behind the map) shows around the Earth.
- The same country card appears on click. **Explore** flies to the country, sets the map mode back to Classic, and selects the country (`selectCountry`), which opens the existing Travel panel.
- If the GIBS tiles fail to load, the globe falls back to the Classic style (still in globe projection).

## Shared pieces

- **World outlines**: `scripts/import-countries.ts` additionally writes `public/data/world-countries-110m.geojson` (Natural Earth 1:110m, simplified, properties limited to ISO code and name; target ≤ 200 KB). Existing Europe/curated outlines are unchanged.
- **Country lookup**: `src/lib/globe/pick-country.ts` — converts a point on the sphere (or a map click) to longitude/latitude and finds the containing country by point-in-polygon against the world outlines (bounding-box prefilter first). Pure and unit-tested.
- **Card data**: `src/lib/globe/country-card.ts` — for a country code, returns name, live status, place count and a cover photo (the most popular place's first photo) from the existing catalogue. Used by both globes.
- **Card UI**: `src/components/globe/country-card.tsx`, shared by both globes.
- **Spin**: `src/lib/globe/use-auto-spin.ts` — auto-spin state with pause on interaction, 10 s resume, and reduced-motion support. Timing logic is pure and unit-tested; each globe applies the rotation in its own way.
- **Starfield**: `src/components/globe/starfield.tsx` — the background for the map mode; the landing globe draws its own in Three.js.

## Assets

- `scripts/import-globe-assets.ts` downloads NASA Blue Marble source images (public domain) and produces into `public/globe/`:
  - `earth-day-4k.jpg` (desktop) and `earth-day-2k.jpg` (phones, chosen by screen width),
  - `earth-ocean-mask-2k.png`, `earth-clouds-2k.png`,
  - `earth-static.jpg` for the loading/fallback image.
  - Target total ≈ 3–5 MB desktop, ≈ 1.5 MB phones. Attribution "NASA Visible Earth / Blue Marble" is added to the app's credits.
- The map mode streams tiles from GIBS; nothing is hosted for it.

## Performance

- Three.js and react-three-fiber load only on `/`, after first render (≈ 600 KB compressed).
- Rendering pauses when the tab is hidden or the globe is scrolled out of view; frame rate is capped on phones; pixel ratio capped at 2.
- The map-mode globe adds no new dependency.

## Fallbacks and accessibility

- No WebGL, or the landing globe fails to load: the static Earth image plus a plain list of live countries linking to `/explore?country=XX`.
- Reduced motion: no auto-spin; Explore jumps instead of flying.
- A "Choose a country" button opens a keyboard- and screen-reader-accessible list of all live countries (and "Coming soon" ones), giving the same card without using the globe.

## Testing

- Unit: `pick-country` (Paris → FR, Colombo → LK, Malé → MV, a mid-Atlantic point → none, a point on the antimeridian handled); `country-card` (live vs coming soon, place counts, cover photo present); auto-spin timing (pause, resume after 10 s, reduced motion).
- Browser check with screenshots of both globes: drag, click a live country (card with Explore), click a non-live country (Coming soon), Explore on the landing page opens the right country, Explore in map mode flies in and opens Travel; reduced-motion behaviour.
- Existing typecheck, lint and test suite stay green.

## Out of scope

- Day/night shading and city lights.
- Country names drawn on the imagery.
- Continent selection.
- Curating more countries.
