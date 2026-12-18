# Visit virtually — design

**Date:** 2026-12-18  
**Status:** Approved in chat; awaiting spec review before implementation  
**Goal:** Let a traveller stand at (or near) a place from the destination panel so they can judge whether it is worth putting on their trip.

## Problem

ATLAS shows curated facts, Commons photos and a map pin. That is not enough to feel “what is it like there.” Travellers want a street-level look-around, like Google Maps Street View, before committing a stop.

## Decision

**Street-level panorama with Google Street View when configured, otherwise Mapillary.** If neither can show a view near the place, show a clear empty state (do not invent imagery or pretend a distant photo is “here”).

| Option | Verdict |
| --- | --- |
| A. Google + Mapillary fallback | **Chosen** — best coverage when a Google key exists; still works without it |
| B. Google only | Rejected — button dead without a key |
| C. Map-only 3D flyover | Rejected as primary — scenic, not “standing there” (may be a later enhancement) |

## User experience

### Entry

- On the place side panel (and the full destination page), add a secondary action **Visit virtually** next to **Add to trip** / **Full guide**.
- Available for any place that has coordinates (curated and Wikipedia-sourced).
- Icon: something like a street-view / person-in-circle cue (Lucide), label always “Visit virtually”.

### Viewer

- Opens as a **modal overlay** (full viewport on mobile; large centred panel on desktop, ~min 70vh) over Explore or the destination page.
- Title: place name + short source line (“Google Street View” or “Mapillary”).
- Controls: close (Esc / button), optional “Open in Google Maps” / “Open in Mapillary” external link when that source is active.
- While resolving: skeleton / short “Looking for a view near …” status — no silent hang.
- Interaction: drag / touch to look around; zoom if the provider supports it. No requirement to sync the ATLAS map camera while the modal is open.

### Empty / failure

- Copy along the lines of: **No street-level view near this place yet.** Point back to the licensed photos on the card.
- Reasons: no Google key and no Mapillary token; no imagery within search radius; provider error. Surface a short reason in the UI (and log detail for debugging). Never show a panorama from an unrelated far location without saying so.

### Honesty

- Label the source clearly.
- Do not imply ATLAS captured the imagery.
- Do not present Mapillary / Street View as “live” CCTV; it is the latest available street-level capture near the coordinates.

## Technical design

### Resolution order

For place coordinates `(lat, lng)`:

1. **Google Street View** (if `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set): use Maps JavaScript `StreetViewService.getPanorama` with `location` and a generous `radius` (e.g. 100–250 m for cities; still fail closed if none). Prefer outdoor panoramas. Embed with `StreetViewPanorama` in the modal.
2. Else **Mapillary** (if a Mapillary client token is available): server route finds the best nearby image via Graph API radius search (`lat`/`lng`/`radius`, prefer 360°), then the client opens MapillaryJS (or equivalent) on that image id. If radius (max 50 m on Mapillary’s API) returns nothing, one **bbox widening** pass (order of a few hundred metres) is allowed; beyond that → empty state. Do not jump kilometres away.
3. Else → empty state.

Google is tried first when the public key exists even if Mapillary is also configured.

### API surface

- **Client:** `VisitVirtuallyButton` + `VirtualVisitModal` under something like `src/components/destinations/`.
- **Server:** `GET /api/street-view?lat=&lng=&slug=` (or equivalent) that returns JSON:
  - `{ source: "google", status: "available" }` when the client should open Street View itself (key is public), **or**
  - `{ source: "mapillary", imageId, capturedAt?, attribution?, coordinates? }` after server-side Graph lookup,
  - `{ source: null, reason: "…" }` when nothing is near.
- Mapillary **client token stays server-side** (`MAPILLARY_ACCESS_TOKEN`) — not `NEXT_PUBLIC_*`. The browser only receives an image id / viewer config.
- Google Maps JS key is public by design (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`); document domain restrictions in `.env.example` / README. Prefer reusing one Google project: enable **Maps JavaScript API** + **Street View Static/apis as required**; keep `GOOGLE_ROUTES_API_KEY` separate if it is restricted to Routes only.

### Dependencies

- Prefer **loading Google Maps JS only when the modal opens** (dynamic script), not on every Explore visit.
- MapillaryJS (or official viewer) only when falling back to Mapillary — dynamic import.
- Avoid new deps if an iframe/embed is enough and still accessible; otherwise add the smallest official viewer package and justify it in the PR/README.

### Env (`.env.example`)

```
# Optional. Public Maps JavaScript key with Street View enabled.
# Restrict to your domains in Google Cloud Console.
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=

# Optional. Mapillary client token (server-only) for street-level fallback.
# https://www.mapillary.com/dashboard/developers
MAPILLARY_ACCESS_TOKEN=
```

Feature works in degraded form with neither key (button still opens → empty state explaining that street-level view is not configured / not available).

### Accessibility

- Modal: focus trap, Esc to close, labelled dialog.
- Panorama canvas may be limited for screen readers — provide text alternative: place name, source, and link to external viewer / photos.

### Testing

- Unit: resolution preference (Google key present → google; else Mapillary token → mapillary; else null); Mapillary empty / success parsing; no coordinate invention.
- Component / e2e: button visible on a known place panel; modal opens; Esc closes. Mock the API in e2e so CI does not depend on live Google/Mapillary. Optional manual check with real keys locally.
- Do not add long full-suite waits for this feature alone; one targeted e2e is enough until the next country batch.

## Out of scope (this iteration)

- Indoor museum tours, paid 360 content, or drone video.
- Syncing ATLAS map pitch/bearing to the panorama.
- Caching panoramas in Supabase.
- “Visit virtually” from map marker context menu (panel/page only first).
- Using Street View imagery as trip cover photos.

## Success criteria

1. From a place panel, one click opens a look-around view when imagery exists near the coordinates.
2. With only Mapillary configured, a covered European street still works.
3. With Google configured, coverage improves and the UI says “Google Street View”.
4. Remote mountain / uncaptured spots fail clearly, without a misleading far-away panorama.
5. No API secrets in the client bundle beyond the documented public Google Maps JS key.
