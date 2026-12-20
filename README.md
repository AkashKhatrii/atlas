# ATLAS — Explore the world. Plan your journey.

ATLAS is a map-first travel planner. Explore curated destinations on an editorial map, build a day-by-day itinerary with drag and drop, see real routes and timetables between stops, estimate a budget, and ask an assistant that can search, route and suggest changes — which you always confirm.

Seventeen countries are live: Switzerland, France, Italy, Austria, Germany, Spain (mainland), the United Kingdom, the Netherlands, Portugal (mainland), Czechia and Greece in Europe; Thailand, the Maldives, the United Arab Emirates and Sri Lanka in Asia; and Seychelles and Mauritius in Africa — 738 curated places in total. Switzerland, Italy, Austria and Thailand are covered in depth (towns, villages and the major sights in and around them); the other countries so far list their headline destinations and landmarks. Every curated place has Wikidata coordinates, licensed photography and editorial guidance (summary, highlights, visit length, best season, getting there, tips). Cost guidance (lodging, food, admissions, fare estimates) still exists only for Switzerland. The catalogue, data pipeline and database are built to add countries one at a time.

## What works today

- **Explore**: a map with Classic, Terrain (optional 3D), Illustrated (a travel-poster look: teal sea, parchment land, brown rail lines) and Cartoon styles (a flat, bright game-board map: land coloured by real elevation, sea by real depth, solid time pills and gently moving route lines). A photo-real 3D globe (landing page and the Globe map style) lets you spin the Earth and pick a country; globe imagery is NASA Blue Marble. At continent zoom, 29 countries carry an illustrated sticker of a signature sight (the Eiffel Tower for France, the Matterhorn for Switzerland…), placed at the map's own country label so no coordinates are invented; the artwork is AI-generated illustration in `public/landmarks/`, decorative only. A "Where do you want to travel?" bar suggests countries as you type; **Travel** frames that country, shows all its places, and lists them north to south with checkboxes, so you can add several at once to a day of your trip, a new day, or a new trip (in map order, skipping any already in the trip). **Visit virtually** on a place card opens a satellite map beside a street-level look-around (Google Street View when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set, otherwise Mapillary with `MAPILLARY_ACCESS_TOKEN`). Click the map to look from another spot; if nothing is nearby, ATLAS says so instead of inventing a view. Place names are placed so they never overlap each other or another pin: trip stops, then towns, then the best-known sights keep their labels, and the rest show on hover or as you zoom in. The map also has a region picker that frames and holds the map on one continent, clustered places, country selection, search, and category filters. Click a place for a panel with Wikimedia Commons photography (license and author on every image), Wikidata facts, best season, visit length and admission guidance.
- **Any place on Wikipedia**: search also finds places ATLAS hasn't curated (Wikipedia articles with coordinates). Their cards are built live from Wikipedia, Wikidata and Commons, are labelled "Open data, not curated by ATLAS", and have no visit length, season or price guidance. They can be added to trips like any other place.
- **Guided start**: the home page and **Plan a trip** (also from My Trips and each country panel) ask where, when, who and what pace, then draft a trip from curated places only: base towns chosen by popularity, season and interests, ordered to avoid back-tracking, each day filled within its visit hours, with night stays set. When there aren't enough places for the days asked, it says so rather than padding.
- **Share and export**: a trip's **Share** menu copies a read-only link (the trip is compressed into the URL fragment, so it works for guest trips and never reaches the server; expenses and private notes are left out), opens a printable day-by-day page for PDF, and downloads an `.ics` calendar file with one all-day event per day. Shared links are snapshots; the recipient can save their own copy.
- **Destinations**: an index of every curated place, and a page per place.
- **My Trips / Trip Planner**: create a trip, add places per day (inline search with nearby suggestions), drag stops within and between days, drag whole days to reorder them (mouse, touch and keyboard; dates follow the new order, with undo), add/remove days, per-leg travel modes, notes. The map shows numbered stops and route lines per day.
- **Night stays**: each night has a town-level stay. ATLAS suggests one (where the day ends, or the town an attraction belongs to) and you can change it. Each day starts with a leg from that stay and ends with a leg back to it, except the last day. "Plan stays" compares nearby curated towns by real routed travel time, counts each hotel change as 45 min, and only changes stays when you apply its proposal. It doesn't check hotel availability.
- **Routes**: live Swiss public transport timetables; driving, walking and cycling via Google Routes or OSRM when configured. Anything else is a clearly labelled demo estimate.
- **Budget**: lodging, food, admissions and transport — with verified prices, estimates and your own entries kept separate. Lodging is priced per room: set how many hotel rooms you'll book next to the traveller count (it assumes one room per two travellers until you do), and the budget notes when more than two people share a double-room price.
- **Assistant**: Anthropic, OpenAI or DeepSeek with tool calling, or an offline planner using the same tools. It proposes changes; you apply them (with undo).
- **Accounts (optional)**: Supabase magic-link sign-in syncs trips and preferences. Without it, trips stay in the browser (guest mode).

## Quick start

Requires Node.js 20+.

```bash
npm install          # also copies the MapLibre worker into public/vendor
cp .env.example .env.local   # optional — everything works without keys
npm run dev
```

Open http://localhost:3000. With no environment variables you get keyless maps (OpenFreeMap + AWS Terrain Tiles), live Swiss timetables, demo routing for other modes, guest-mode trips and the offline assistant.

## Data honesty

ATLAS never invents coordinates, prices, opening hours, schedules or fares.

| Data                               | Source                                | How it's shown                                                                                                                          |
| ---------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Coordinates, elevation, population | Wikidata (imported, committed)        | As published, with the Wikidata ID                                                                                                      |
| Places outside the catalogue       | Wikipedia + Wikidata, looked up live  | Labelled open data; only published facts, no editorial guidance (cached 24 h on the server)                                             |
| Photos                             | Wikimedia Commons                     | Author, license and source link on every image                                                                                          |
| Public transport times             | transport.opendata.ch                 | **Live** for the trip date, or **Timetable\*** when the date is beyond the published timetable (a reference date is used and named)     |
| Driving / walking / cycling        | Google Routes or OSRM if configured   | **Live**                                                                                                                                |
| Anything without a live provider   | Straight-line × detour factor         | **Demo** — never presented as directions                                                                                                |
| Fares                              | Only when a provider returns one      | **Verified**; otherwise per-km **estimates** with the assumptions stated                                                                |
| Lodging, food, admissions          | Editorial guidance, reviewed mid-2025 | **Estimate**, with the review date. Outside Switzerland there's no guidance yet, so those days are left out of the budget (and said so) |
| Opening hours                      | Not stored                            | The assistant says so and points to the operator's website                                                                              |

Routes are cached with an expiry (timetables 30 minutes, road routes a day, fallbacks after a live failure under a minute, so live data is retried soon) and are never treated as permanently valid.

## Architecture

```
src/
  app/                 Next.js App Router pages and Route Handlers (/api/*)
  components/          UI: map, explore, destinations, itinerary, routing, budget, ai, settings
  config/              env.ts (public), server-env.ts (server-only secrets), categories
  data/catalog/        Curated editorial content per country (typed)
  data/generated/      Imported Wikidata facts + Commons media (npm run data:import)
  features/
    destinations/      Catalogue, search, repository (static or Supabase), open-data places (wd-q… slugs)
    itineraries/       Pure itinerary operations, leg derivation, local/cloud repositories
    routing/           Provider-agnostic routing service, cost heuristics, client hooks
    budget/            Budget computation (verified / estimate / user kept apart)
    ai/                Tools (zod schemas), engines (Anthropic, OpenAI, offline), proposals
  lib/maps/            Map styles (classic, terrain, illustrated) and continent framing
  lib/providers/       Map tiles; Wikimedia (Wikipedia/Wikidata/Commons); routing: swiss-transit, osrm, google, demo
supabase/              Migrations (PostGIS + RLS) and generated seed
scripts/               Data import, country outlines, seed generation
tests/                 Vitest unit tests and Playwright end-to-end tests
```

Key decisions:

- **Every itinerary change goes through pure functions** (`features/itineraries/operations.ts`). The planner applies them optimistically and saves after a short debounce; the assistant produces proposals that call the same functions only after you confirm.
- **Only changed legs are re-routed.** Each leg has a request identity (`from>to|mode|date`); moving a stop re-requests only the legs whose identity changed. Requests are de-duplicated in flight and cached until they expire, on both server and client.
- **Providers are swappable.** Routing providers implement one interface; the service tries live providers in order and falls back to demo with an explanation. Map styles switch between MapTiler and OpenFreeMap based on configuration.
- **Secrets stay on the server.** `server-env.ts` imports `server-only`, so importing it from client code fails the build. Only `NEXT_PUBLIC_*` values reach browsers.

## Supabase (optional)

1. Create a Supabase project. Copy the project URL and anon key into `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
2. Apply the schema and seed, either with the Supabase CLI:
   ```bash
   supabase link --project-ref <ref>
   supabase db push                 # supabase/migrations
   psql "$DATABASE_URL" -f supabase/seed.sql
   ```
   or by pasting `supabase/migrations/*.sql` and then `supabase/seed.sql` into the SQL editor.
3. In **Authentication → URL Configuration**, add your site URL and `https://<your-domain>/settings` as a redirect URL (and `http://localhost:3000/settings` for development).
4. Optional: set `DESTINATIONS_SOURCE=supabase` to serve destination APIs from the database instead of the bundled catalogue.

Schema overview: `countries`, `destinations`, `attractions`, `attraction_media`, `attraction_facts` (public read-only catalogue, PostGIS `geography` points) and `itineraries`, `itinerary_days`, `itinerary_stops`, `route_legs`, `expenses`, `user_preferences` (owner-only via Row Level Security). Trips are saved and loaded through `save_itinerary`, `get_itinerary` and `list_itineraries`, which run as the calling user so RLS always applies. A stop references exactly one of a destination, an attraction, or an open-data place (`external_ref`, a validated Wikidata slug such as `wd-q1201304`). `route_legs` keeps per-leg mode choices and short-lived route summaries with an `expires_at`.

Regenerate the seed after changing the catalogue: `npm run data:seed`.

## Deploying (GitHub → Vercel + Supabase)

1. Push the repository to GitHub and import it in Vercel (framework preset: Next.js; no build settings needed).
2. Add environment variables from `.env.example` in Vercel → Settings → Environment Variables. Only add AI and routing keys as server variables (no `NEXT_PUBLIC_` prefix).
3. Set up Supabase as above, using the Vercel domain for the auth redirect URL.
4. Deploy. `postinstall` copies the MapLibre worker into `public/vendor` during the build.

The assistant endpoint is rate limited per IP in memory (20 requests/minute per server instance). For multi-instance production traffic, put a shared limiter (e.g. Vercel KV / Upstash) in `src/lib/api/rate-limit.ts`.

## Testing

```bash
npm run typecheck    # next typegen + tsc
npm run lint
npm test             # Vitest: operations, legs, budget, routing fallback, ordering, proposals, offline assistant
npm run test:e2e     # Playwright: the acceptance flow on desktop and mobile
```

Unit tests run without network access (live providers fail and the demo fallback is exercised). End-to-end tests start `npm run dev` unless `E2E_BASE_URL` points at a running instance; first install a browser with `npx playwright install chromium`.

## Adding a country

1. Add curated entries in `src/data/catalog/<country>.ts` (editorial text, categories, the exact English Wikipedia title as `wikiTitle`) and register them in `src/data/catalog/index.ts`. Only add cost guidance (`costs`, `admission` amounts) with reviewed sources and `asOf` dates; without it, leave `admission: []` and omit `costs`, and the budget reports those days as unpriced.
2. Run `npm run data:import -- <slug> <slug>…` to fetch coordinates, facts and licensed media (Wikimedia allows clients without contact details in their User-Agent about 10 requests a minute, so the script spaces requests 6.5 s apart and honours `Retry-After`; tune with `WIKIMEDIA_MIN_INTERVAL_MS`. A full country takes roughly 10–15 minutes. It warns when a `wikiTitle` is a redirect). Review the images and add exclusions in `scripts/import-attractions.ts` for off-topic files. `tests/unit/catalog.test.ts` checks every entry has imported coordinates inside its country's bounds.
3. A country with curated places is live automatically; its default zoom is derived from its bounds clipped to its places. Add its continent to `CURATED_CONTINENTS` (`src/lib/maps/continents.ts`) if it isn't there yet.
4. If a national timetable API exists, add a routing provider in `src/lib/providers/routing/` and register it in `features/routing/service.ts`.
5. `npm run data:seed` and apply the seed.

## Known limitations

- Swiss timetables come from a free community API with rate limits; when it is busy, legs fall back to demo estimates (labelled) and retry after a few minutes.
- Driving, walking and cycling are demo estimates unless `GOOGLE_ROUTES_API_KEY` or `OSRM_BASE_URL` is configured.
- Cost guidance is editorial and dated; exchange rates are reference rates. Lodging, food, admission and fare estimates exist only for Switzerland; the other curated countries have editorial guidance but no prices, so budget days there are reported as unpriced.
- Madeira, the Azores and the Canary Islands aren't curated yet (they sit outside the map's Europe frame).
- Open-data search uses English Wikipedia; categories for those places are inferred from the Wikidata description and can be imperfect.
- Country outlines (hover and select) cover Europe and the curated countries elsewhere; the rest of the world shows the base map and search.
- Cloud sync is last-write-wins per trip.
