# Visit virtually Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a **Visit virtually** action on place details that opens a street-level look-around (Google Street View when configured, else Mapillary), or a clear empty state.

**Architecture:** A server route resolves the best nearby panorama (Google Street View Metadata API, then Mapillary Graph radius/bbox). The client opens an existing `Dialog` with an iframe embed (Google Maps Embed streetview, or Mapillary embed) so no heavy Maps/Mapillary JS packages are required. Resolution preference and empty-state copy live in a pure module with unit tests.

**Tech Stack:** Next.js App Router API route, zod, existing Dialog/Button, vitest, Playwright (mocked API).

## Global Constraints

- Never invent coordinates or claim a distant panorama is “at” the place without saying so.
- Mapillary token is server-only (`MAPILLARY_ACCESS_TOKEN`); Google Maps JS/Embed key may be `NEXT_PUBLIC_*` with domain restrictions.
- Prefer Google when its public key is set; else Mapillary; else empty.
- No new npm dependencies unless embeds prove insufficient.
- Match existing ATLAS UI patterns (`Dialog`, `Button`, destination header actions).
- Spec: `docs/superpowers/specs/2026-12-18-virtual-visit-design.md`.

## File map

| File                                                                 | Role                                           |
| -------------------------------------------------------------------- | ---------------------------------------------- |
| `src/lib/street-view/types.ts`                                       | Shared response types / zod schema             |
| `src/lib/street-view/resolve.ts`                                     | Pure preference + empty reasons (testable)     |
| `src/lib/providers/street-view/google.ts`                            | Metadata lookup + embed URL builder            |
| `src/lib/providers/street-view/mapillary.ts`                         | Graph API nearest image + embed URL            |
| `src/app/api/street-view/route.ts`                                   | `GET ?lat=&lng=` → JSON result                 |
| `src/components/destinations/visit-virtually.tsx`                    | Button + modal                                 |
| `src/components/destinations/destination-detail.tsx`                 | Wire button next to Add to trip                |
| `src/config/env.ts` / `server-env.ts` / `.env.example` / `README.md` | Keys + docs                                    |
| `tests/unit/street-view.test.ts`                                     | Resolution + URL builders                      |
| `tests/e2e/acceptance.spec.ts` or small e2e                          | Button opens modal (mocked `/api/street-view`) |

---

### Task 1: Resolution types and pure logic

**Files:**

- Create: `src/lib/street-view/types.ts`
- Create: `src/lib/street-view/resolve.ts`
- Test: `tests/unit/street-view.test.ts`

**Produces:**

- `StreetViewResult` discriminated union: `{ source: "google", embedUrl, externalUrl }` | `{ source: "mapillary", embedUrl, externalUrl, imageId }` | `{ source: null, reason: string }`
- `chooseStreetViewSource({ googleAvailable, mapillaryAvailable })` → `"google" | "mapillary" | null`
- `emptyReason(kind)` copy helpers

- [x] **Step 1:** Write unit tests for preference order and empty reasons
- [x] **Step 2:** Implement types + resolve helpers until tests pass
- [x] **Step 3:** Commit (skipped — only commit when asked)

### Task 2: Providers + API route

**Files:**

- Create: `src/lib/providers/street-view/google.ts`
- Create: `src/lib/providers/street-view/mapillary.ts`
- Create: `src/app/api/street-view/route.ts`
- Modify: `src/config/env.ts`, `src/config/server-env.ts`, `.env.example`

**Produces:**

- `lookupGoogleStreetView(lat, lng, key)` → result or null (Metadata API; radius ~200 m; outdoor preferred)
- `lookupMapillary(lat, lng, token)` → result or null (radius 50 m, then one bbox ~150–300 m; no multi-km jumps)
- `GET /api/street-view?lat=&lng=` validates with zod, runs preference order, returns `StreetViewResult`

- [x] **Step 1:** Unit-test URL builders / response parsing with mocked fetch
- [x] **Step 2:** Implement providers + route
- [x] **Step 3:** Wire env vars; document in `.env.example`
- [x] **Step 4:** Commit (skipped — only commit when asked)

### Task 3: UI — Visit virtually button + modal

**Files:**

- Create: `src/components/destinations/visit-virtually.tsx`
- Modify: `src/components/destinations/destination-detail.tsx`
- Modify: `README.md` (short Explore bullet)

**Produces:**

- Button “Visit virtually” always visible when place has coordinates
- Modal: loading → iframe (title/source) or empty state with photos hint; Esc/close; external “Open in …” link
- Fetch `/api/street-view?lat=&lng=` on open (not on every panel mount)

- [x] **Step 1:** Implement component using existing Dialog
- [x] **Step 2:** Insert next to `AddToTripMenu` in `DestinationDetail`
- [x] **Step 3:** README note
- [x] **Step 4:** Commit (skipped — only commit when asked)

### Task 4: Verification

**Files:**

- Modify or create: e2e coverage with route mock
- Run: unit, tsc, eslint, prettier, targeted e2e

- [ ] **Step 1:** Add Playwright check: open place panel → Visit virtually → dialog visible (mock API success + empty)
- [ ] **Step 2:** `npx vitest run`, `npx tsc --noEmit`, eslint/prettier on touched files
- [ ] **Step 3:** Commit

---

## Manual check (local keys)

1. With neither key: button → empty explaining unavailable.
2. With Mapillary only: city street (e.g. Vienna centre) shows panorama.
3. With Google key (Embed + Street View Metadata enabled): same place prefers Google labelling.
