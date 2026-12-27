# Origin-based arrival and departure cities Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When arrival or departure is blank, ATLAS chooses those cities from where the traveller is coming from and from listed nonstop flights.

**Architecture:** A local WhatFliesWhere import supplies worldwide airports and nonstop routes. `chooseGateways` matches the origin, then picks one city when that city has a listed nonstop both ways, otherwise an open-jaw pair, otherwise destination gateways. Standard Planning and Plan with AI both call this before the route is designed. A typed city is kept.

**Tech Stack:** Next.js 16, TypeScript, Vitest, WhatFliesWhere CSV (CC BY 4.0), existing OurAirports airport match and gateway score.

**Spec:** `docs/superpowers/specs/2026-12-25-origin-gateways-design.md`

## Global Constraints

- A listed route means a nonstop flight was on sale when the list was checked. It does not mean a seat exists on the traveller's dates.
- ATLAS does not invent fares, airlines, or flight times.
- A city the traveller typed is kept.
- The plan credits WhatFliesWhere and links to `https://whatflieswhere.com/data/routes`.
- Tests use a fixed route list and do not call the network.
- Commit only when the user asks. Plan steps that say commit stay optional until then.

## File Structure

| File | Responsibility |
|---|---|
| `scripts/import-flight-routes.ts` | Download WhatFliesWhere airports and routes, write the local copy |
| `src/data/generated/flight-routes.generated.json` | Airports, nonstop pairs, and the list date |
| `src/features/planning/flight-routes.ts` | Load the local copy and answer nonstop checks |
| `src/features/planning/origin-gateways.ts` | Match the origin and choose arrival and departure towns |
| `src/features/planning/interpret.ts` | Call the chooser when a city is blank |
| `src/features/ai/planner/profile.ts` | Keep the chosen ends instead of opening the route |
| `src/features/ai/planner/orchestrator.ts` | Stop replacing chosen ends from the last overnight base |
| `src/components/start/guided-start.tsx` | Travelling from field |
| `src/lib/validation/api.ts` | Accept `originPlace` |
| `src/features/planning/types.ts` | Add `originPlace` to the trip request |
| `src/features/itineraries/draft.ts` | Pass `originPlace` through draft answers |
| `tests/unit/origin-gateways.test.ts` | Choice rules |
| `tests/unit/origin-gateways.fixture.ts` | Fixed airports and routes |
| `package.json` | `data:flights` script |

---

### Task 1: Import the nonstop route list

**Files:**
- Create: `scripts/import-flight-routes.ts`
- Create: `src/data/generated/flight-routes.generated.json`
- Create: `src/features/planning/flight-routes.ts`
- Modify: `package.json`
- Test: `tests/unit/flight-routes.test.ts`

**Interfaces:**
- Produces: `FlightRouteData`, `loadFlightRoutes()`, `hasNonstop(fromIata: string, toIata: string, data?: FlightRouteData): boolean`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { hasNonstop, type FlightRouteData } from "@/features/planning/flight-routes";

const data: FlightRouteData = {
  source: "WhatFliesWhere",
  sourceUrl: "https://whatflieswhere.com/data/routes",
  license: "CC BY 4.0",
  asOf: "2026-12-24",
  airports: [
    { iata: "BOM", city: "Mumbai", countryCode: "IN" },
    { iata: "ZRH", city: "Zurich", countryCode: "CH" },
    { iata: "GVA", city: "Geneva", countryCode: "CH" },
  ],
  routes: ["BOM>ZRH", "ZRH>BOM"],
};

describe("nonstop route list", () => {
  it("finds a listed direction and rejects a missing one", () => {
    expect(hasNonstop("BOM", "ZRH", data)).toBe(true);
    expect(hasNonstop("ZRH", "BOM", data)).toBe(true);
    expect(hasNonstop("BOM", "GVA", data)).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx vitest run tests/unit/flight-routes.test.ts`

Expected: FAIL because `@/features/planning/flight-routes` does not exist.

- [ ] **Step 3: Write the import and loader**

`scripts/import-flight-routes.ts` downloads:

- `https://whatflieswhere.com/data/airports.csv`
- `https://whatflieswhere.com/data/routes.csv`

Keep airports with a 3-letter IATA, city, and country code. Keep route rows whose `from_iata` and `to_iata` are both in that airport set. Store each route as `FROM>TO`. Set `asOf` from the first route row's `as_of`. Write `src/data/generated/flight-routes.generated.json`.

Add to `package.json`:

```json
"data:flights": "tsx scripts/import-flight-routes.ts"
```

`src/features/planning/flight-routes.ts`:

```ts
import data from "@/data/generated/flight-routes.generated.json";

export interface FlightAirport {
  iata: string;
  city: string;
  countryCode: string;
}

export interface FlightRouteData {
  source: string;
  sourceUrl: string;
  license: string;
  asOf: string;
  airports: FlightAirport[];
  routes: string[];
}

const loaded = data as FlightRouteData;
const routeSet = new Map<FlightRouteData, Set<string>>();

export function loadFlightRoutes(): FlightRouteData {
  return loaded;
}

export function hasNonstop(fromIata: string, toIata: string, routes: FlightRouteData = loaded): boolean {
  let set = routeSet.get(routes);
  if (!set) {
    set = new Set(routes.routes);
    routeSet.set(routes, set);
  }
  return set.has(`${fromIata}>${toIata}`);
}
```

Run: `npm run data:flights`

Expected: the generated file exists, `asOf` is a date, and `BOM>ZRH` is present.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run tests/unit/flight-routes.test.ts`

Expected: PASS

---

### Task 2: Choose arrival and departure from the origin

**Files:**
- Create: `src/features/planning/origin-gateways.ts`
- Create: `tests/unit/origin-gateways.fixture.ts`
- Create: `tests/unit/origin-gateways.test.ts`

**Interfaces:**
- Consumes: `FlightRouteData`, `hasNonstop`, `airportFor`, `gatewayScore`, `isBaseEligible`, `pickGateway`
- Produces: `chooseGateways(input: GatewayChoiceInput): GatewayChoice`

```ts
export interface GatewayChoiceInput {
  originPlace?: string | null;
  arrivalPlace?: string | null;
  departurePlace?: string | null;
  countries: string[];
  places: Place[];
  data?: FlightRouteData;
}

export interface GatewayChoice {
  arrival: Place | null;
  departure: Place | null;
  assumptions: string[];
}
```

- [ ] **Step 1: Write the fixture and failing tests**

`tests/unit/origin-gateways.fixture.ts`:

```ts
import type { FlightRouteData } from "@/features/planning/flight-routes";

export const flightFixture: FlightRouteData = {
  source: "WhatFliesWhere",
  sourceUrl: "https://whatflieswhere.com/data/routes",
  license: "CC BY 4.0",
  asOf: "2026-12-24",
  airports: [
    { iata: "BOM", city: "Mumbai", countryCode: "IN" },
    { iata: "DEL", city: "New Delhi", countryCode: "IN" },
    { iata: "BLR", city: "Bengaluru", countryCode: "IN" },
    { iata: "ZRH", city: "Zurich", countryCode: "CH" },
    { iata: "GVA", city: "Geneva", countryCode: "CH" },
    { iata: "AAA", city: "Alpha", countryCode: "ZZ" },
  ],
  routes: ["BOM>ZRH", "ZRH>BOM", "DEL>ZRH", "ZRH>DEL", "BLR>ZRH", "ZRH>BLR", "AAA>ZRH", "GVA>AAA"],
};
```

`tests/unit/origin-gateways.test.ts` covers every spec case:

```ts
import { describe, expect, it } from "vitest";
import { listPlaces } from "@/features/destinations/catalog";
import { chooseGateways } from "@/features/planning/origin-gateways";
import { flightFixture } from "./origin-gateways.fixture";

const places = listPlaces();
const swiss = { countries: ["CH"], places, data: flightFixture };

describe("origin gateways", () => {
  it("uses Zurich both ways from Mumbai when Zurich is the listed nonstop", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Mumbai" });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/Mumbai and Zurich/);
    expect(choice.assumptions.join(" ")).toMatch(/2026-12-24/);
  });

  it("matches Delhi to New Delhi and India to any Indian airport", () => {
    expect(chooseGateways({ ...swiss, originPlace: "Delhi" }).arrival?.slug).toBe("zurich");
    const india = chooseGateways({ ...swiss, originPlace: "India" });
    expect(india.departure?.slug).toBe("zurich");
    expect(india.assumptions.join(" ")).toMatch(/Mumbai|Delhi|Bengaluru/);
  });

  it("uses two cities when no single city has a listed nonstop both ways", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "AAA" });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("geneva");
  });

  it("falls back to destination gateways when no nonstop is listed", () => {
    const choice = chooseGateways({
      ...swiss,
      originPlace: "Mumbai",
      data: { ...flightFixture, routes: [] },
    });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.departure?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/connection may be needed/);
  });

  it("keeps a typed arrival city", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Mumbai", arrivalPlace: "geneva" });
    expect(choice.arrival?.slug).toBe("geneva");
    expect(choice.departure?.slug).toBe("zurich");
  });

  it("chooses destination gateways when travelling from is blank", () => {
    const choice = chooseGateways({ ...swiss, originPlace: null });
    expect(choice.arrival?.slug).toBe("zurich");
    expect(choice.assumptions.join(" ")).toMatch(/direct flights were not checked/);
  });

  it("reports an unmatched origin and claims no direct flight", () => {
    const choice = chooseGateways({ ...swiss, originPlace: "Atlantis" });
    expect(choice.assumptions.join(" ")).toMatch(/could not be placed/);
    expect(choice.assumptions.join(" ")).not.toMatch(/listed nonstop/);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run tests/unit/origin-gateways.test.ts`

Expected: FAIL because `chooseGateways` does not exist.

- [ ] **Step 3: Implement origin matching and the choice rules**

Create `src/features/planning/origin-gateways.ts` with this behaviour:

```ts
import { airportFor } from "@/features/transport/airports";
import type { Place } from "@/types/domain";
import { hasNonstop, loadFlightRoutes, type FlightAirport, type FlightRouteData } from "./flight-routes";
import { pickGateway } from "./interpret";
import { gatewayScore, isBaseEligible } from "./metadata";

export interface GatewayChoiceInput {
  originPlace?: string | null;
  arrivalPlace?: string | null;
  departurePlace?: string | null;
  countries: string[];
  places: Place[];
  data?: FlightRouteData;
}

export interface GatewayChoice {
  arrival: Place | null;
  departure: Place | null;
  assumptions: string[];
}

const CREDIT = "Nonstop routes are from WhatFliesWhere (https://whatflieswhere.com/data/routes).";

function normal(value: string): string {
  return value.trim().toLowerCase();
}

function countryName(code: string): string {
  return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
}

export function matchOrigin(text: string, data: FlightRouteData): FlightAirport[] {
  const needle = normal(text);
  if (/^[a-z]{3}$/.test(needle)) {
    const airport = data.airports.find((a) => a.iata.toLowerCase() === needle);
    if (airport) return [airport];
  }
  const cities = data.airports.filter((a) => {
    const city = normal(a.city);
    return city === needle || city.split(/[^a-z0-9]+/).includes(needle);
  });
  if (cities.length) return cities;
  return data.airports.filter((a) => a.countryCode.toLowerCase() === needle || normal(countryName(a.countryCode)) === needle);
}

function townAirport(place: Place): string | null {
  return airportFor(place)?.airport.iata ?? null;
}

function candidates(places: Place[], countries: string[]): Place[] {
  return places.filter((p) => countries.includes(p.countryCode) && isBaseEligible(p) && townAirport(p));
}

function best(towns: Place[]): Place | null {
  return [...towns].sort((a, b) => gatewayScore(b) - gatewayScore(a) || a.slug.localeCompare(b.slug))[0] ?? null;
}

function linked(town: Place, origins: FlightAirport[], data: FlightRouteData, direction: "in" | "out"): boolean {
  const iata = townAirport(town);
  if (!iata) return false;
  return origins.some((origin) => (direction === "in" ? hasNonstop(origin.iata, iata, data) : hasNonstop(iata, origin.iata, data)));
}

function findTown(token: string | null | undefined, places: Place[], countries: string[]): Place | null {
  if (!token) return null;
  const needle = normal(token);
  return places.find((p) => countries.includes(p.countryCode) && (p.slug === needle || normal(p.name) === needle)) ?? null;
}

export function chooseGateways(input: GatewayChoiceInput): GatewayChoice {
  const data = input.data ?? loadFlightRoutes();
  const countries = input.countries.map((c) => c.toUpperCase());
  const typedArrival = findTown(input.arrivalPlace, input.places, countries);
  const typedDeparture = findTown(input.departurePlace, input.places, countries);
  if (typedArrival && typedDeparture) return { arrival: typedArrival, departure: typedDeparture, assumptions: [] };

  const towns = candidates(input.places, countries);
  const originText = input.originPlace?.trim() || "";
  const origins = originText ? matchOrigin(originText, data) : [];
  const unmatched = Boolean(originText) && origins.length === 0;
  const canCheck = origins.length > 0;
  const roundTrip = canCheck ? towns.filter((town) => linked(town, origins, data, "in") && linked(town, origins, data, "out")) : [];
  const inbound = canCheck ? towns.filter((town) => linked(town, origins, data, "in")) : [];
  const outbound = canCheck ? towns.filter((town) => linked(town, origins, data, "out")) : [];

  let arrival = typedArrival;
  let departure = typedDeparture;
  if (!arrival && !departure) {
    const both = best(roundTrip);
    if (both) {
      arrival = both;
      departure = both;
    } else if (inbound.length && outbound.length) {
      arrival = best(inbound);
      departure = best(outbound);
    }
  } else if (!departure && typedArrival) {
    departure = linked(typedArrival, origins, data, "out") ? typedArrival : best(outbound) ?? best(roundTrip);
  } else if (!arrival && typedDeparture) {
    arrival = linked(typedDeparture, origins, data, "in") ? typedDeparture : best(inbound) ?? best(roundTrip);
  }

  if (!arrival) arrival = pickGateway(input.places, countries[0]);
  if (!departure) departure = pickGateway(input.places, countries.at(-1)!);

  const assumptions: string[] = [];
  if (!originText) {
    assumptions.push(`Travelling from was not given, so direct flights were not checked. The plan arrives in ${arrival?.name} and leaves from ${departure?.name}.`);
  } else if (unmatched) {
    assumptions.push(`Travelling from "${originText}" could not be placed, so direct flights were not checked. The plan arrives in ${arrival?.name} and leaves from ${departure?.name}.`);
  } else if (arrival && departure && arrival.slug === departure.slug && roundTrip.some((town) => town.slug === arrival!.slug)) {
    const via = origins.filter((origin) => hasNonstop(origin.iata, townAirport(arrival)!, data) && hasNonstop(townAirport(arrival)!, origin.iata, data)).map((origin) => origin.city);
    assumptions.push(`A listed nonstop flight runs between ${via.join(", ") || originText} and ${arrival.name} in both directions, so the plan arrives in ${arrival.name} and leaves from ${arrival.name}. Route list date: ${data.asOf}. ${CREDIT}`);
  } else if (arrival && departure && inbound.some((town) => town.slug === arrival!.slug) && outbound.some((town) => town.slug === departure!.slug)) {
    assumptions.push(`No single city had a listed nonstop both ways. The plan arrives in ${arrival.name} and leaves from ${departure.name}. Route list date: ${data.asOf}. ${CREDIT}`);
  } else {
    assumptions.push(`No listed nonstop flight was found from ${originText}, so the plan uses ${arrival?.name} for arrival and ${departure?.name} for departure and a connection may be needed. Route list date: ${data.asOf}. ${CREDIT}`);
  }
  return { arrival, departure, assumptions };
}
```

`pickGateway` must stay exported from `interpret.ts`. The city-word match makes Delhi match New Delhi.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run tests/unit/origin-gateways.test.ts`

Expected: PASS

---

### Task 3: Use the choice before either planner builds a route

**Files:**
- Modify: `src/features/planning/types.ts`
- Modify: `src/features/planning/interpret.ts`
- Modify: `src/features/ai/planner/profile.ts`
- Modify: `src/features/ai/planner/orchestrator.ts`
- Modify: `tests/unit/airports-gateways.test.ts`
- Modify: `tests/unit/regression-scenarios.test.ts`
- Test: `tests/unit/origin-gateways.test.ts`

**Interfaces:**
- Consumes: `chooseGateways`
- Produces: `TripRequest.originPlace`, and interpreted requests whose blank ends are already chosen

- [ ] **Step 1: Write the failing planner tests**

Add to `tests/unit/origin-gateways.test.ts`:

```ts
import { interpretRequest } from "@/features/planning/interpret";
import { buildTripProfile } from "@/features/ai/planner/profile";

it("gives Standard Planning the chosen Swiss ends before the route", () => {
  const request = interpretRequest(
    {
      countries: ["CH"],
      days: 8,
      startDate: "2027-06-14",
      travelers: 2,
      mode: "transit",
      pace: "balanced",
      interests: [],
      originPlace: "Mumbai",
    },
    places,
  );
  expect(request.arrival?.slug).toBe("zurich");
  expect(request.departure?.slug).toBe("zurich");
});

it("gives Plan with AI the same chosen ends", async () => {
  const { profile } = await buildTripProfile(
    {
      countries: ["CH"],
      days: 8,
      startDate: "2027-06-14",
      travelers: 2,
      mode: "transit",
      pace: "balanced",
      interests: [],
      originPlace: "Mumbai",
    },
    places,
  );
  expect(profile.request.arrival?.slug).toBe("zurich");
  expect(profile.request.departure?.slug).toBe("zurich");
});
```

These tests need the imported route list, not the fixture. After Task 1, Mumbai–Zurich is in the generated file.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run tests/unit/origin-gateways.test.ts`

Expected: FAIL because interpret still defaults arrival with `pickGateway` and leaves departure null, and the AI profile clears both ends.

- [ ] **Step 3: Wire the chooser**

Add `originPlace?: string | null` to `TripRequest`.

In `interpretRequest`, replace the blank-city defaults with `chooseGateways`. Keep `findPlace` for a typed city. Replace the old blank-arrival and blank-departure assumption sentences with the chooser's assumptions.

In `buildTripProfile`, delete the block that sets arrival and departure to null when both cities are blank, and delete the block that copies arrival onto a blank departure. Return `interpreted` after the existing preference merge.

In `withRouteGateways`, return the request unchanged when arrival and departure are already set. Leave the function in place for a missing gateway.

Update `tests/unit/airports-gateways.test.ts` so the route-fill case expects the pre-route choice, and update `tests/unit/regression-scenarios.test.ts` so a blank Swiss or Italian request no longer expects a null arrival and departure.

- [ ] **Step 4: Run the affected tests**

Run: `npx vitest run tests/unit/origin-gateways.test.ts tests/unit/airports-gateways.test.ts tests/unit/regression-scenarios.test.ts`

Expected: PASS

---

### Task 4: Ask where the traveller is coming from

**Files:**
- Modify: `src/lib/validation/api.ts`
- Modify: `src/features/itineraries/draft.ts`
- Modify: `src/components/start/guided-start.tsx`
- Test: `tests/unit/origin-gateways.test.ts`

**Interfaces:**
- Consumes: `originPlace` on the draft request
- Produces: the When step field and the request payload

- [ ] **Step 1: Write the failing schema test**

```ts
import { draftRequestSchema } from "@/lib/validation/api";

it("accepts a travelling-from city or country", () => {
  const parsed = draftRequestSchema.parse({
    countries: ["CH"],
    days: 8,
    startDate: null,
    travelers: 2,
    mode: "transit",
    pace: "balanced",
    interests: [],
    originPlace: "Mumbai",
  });
  expect(parsed.originPlace).toBe("Mumbai");
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx vitest run tests/unit/origin-gateways.test.ts`

Expected: FAIL because `originPlace` is stripped or rejected.

- [ ] **Step 3: Add the field**

In `draftRequestSchema`:

```ts
originPlace: z.string().trim().max(80).nullish(),
```

Add `originPlace` to `DraftAnswers`. In `guided-start.tsx`, add state `originPlace`, include it in the payload, and on the When step add:

```tsx
<div>
  <Label htmlFor="origin-place">Travelling from</Label>
  <Input id="origin-place" value={originPlace} onChange={(e) => setOriginPlace(e.target.value)} placeholder="Optional, e.g. Mumbai or India" />
</div>
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run tests/unit/origin-gateways.test.ts`

Expected: PASS

- [ ] **Step 5: Verify the When step in the browser**

Open `http://localhost:3210/start`, go to When, and confirm Travelling from is present and optional. Start a Switzerland plan with travelling from Mumbai and blank arrival and departure cities. Confirm the assumptions say Zurich both ways and name the route-list date.

---

### Task 5: Check the suite

**Files:**
- Modify: any remaining test that assumed a blank departure stayed unset

- [ ] **Step 1: Run the unit suite**

Run: `npx vitest run`

Expected: PASS. Update only tests whose old assumption was "blank departure stays empty" or "blank AI ends stay open".

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`

Expected: PASS

## Spec coverage

- Travelling from field: Task 4
- WhatFliesWhere import and credit: Task 1 and Task 2 assumptions
- Origin matching, including Delhi and India: Task 2
- One city, open jaw, fallback, typed city, blank origin, unmatched origin: Task 2
- Choice before Standard Planning and Plan with AI: Task 3
- No fares or date-specific seat claims: Global Constraints and Task 2 assumptions
