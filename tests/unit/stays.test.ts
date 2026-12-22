import { beforeEach, describe, expect, it, vi } from "vitest";

// Only the deterministic demo router: no network, and no timetable request spacing to wait for.
vi.hoisted(() => {
  process.env.TRANSIT_PROVIDER = "none";
});

import { computeBudget } from "@/features/budget/compute";
import { getPlace } from "@/features/destinations/catalog";
import { applyStays, deriveLegs, setStay, tripPlaceSlugs } from "@/features/itineraries/operations";
import { CHECKOUT_MINUTES, resolveStays, stayChanges, suggestedStay } from "@/features/itineraries/stays";
import { suggestStays } from "@/features/itineraries/stay-planner";
import type { Place } from "@/types/domain";
import { slugsByDay, tripWith } from "./fixtures";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const lookup = (slug: string) => getPlace(slug);

describe("night stays", () => {
  it("suggests the last town of the day, or the town an attraction belongs to", () => {
    const trip = tripWith([["zurich", "lucerne"], ["harder-kulm"], ["zermatt"]]);
    expect(suggestedStay(trip, 0, lookup)).toBe("lucerne");
    expect(suggestedStay(trip, 1, lookup)).toBe("interlaken");
    expect(resolveStays(trip, lookup)).toEqual([
      { slug: "lucerne", chosen: false },
      { slug: "interlaken", chosen: false },
      null, // no night after the last day
    ]);
  });

  it("prefers the stay the traveller picked, and can go back to the suggestion", () => {
    let trip = tripWith([["zurich"], ["lauterbrunnen"], ["grindelwald"]]);
    trip = setStay(trip, trip.days[0].id, "interlaken");
    expect(resolveStays(trip, lookup)[0]).toEqual({ slug: "interlaken", chosen: true });
    expect(tripPlaceSlugs(trip)).toContain("interlaken");
    trip = setStay(trip, trip.days[0].id, null);
    expect(resolveStays(trip, lookup)[0]).toEqual({ slug: "zurich", chosen: false });
  });

  it("starts each day at the night's stay and ends it by travelling there", () => {
    let trip = tripWith([["zurich"], ["lauterbrunnen"], ["grindelwald"]]);
    trip = applyStays(trip, ["interlaken", "interlaken", null]);
    const legs = deriveLegs(trip, resolveStays(trip, lookup)).map((l) => `${l.dayIndex}:${l.kind}:${l.fromSlug}>${l.toSlug}`);
    expect(legs).toEqual([
      "0:to-stay:zurich>interlaken",
      "1:from-stay:interlaken>lauterbrunnen",
      "1:to-stay:lauterbrunnen>interlaken",
      "2:from-stay:interlaken>grindelwald",
    ]);
    // The morning leg belongs to the stop it arrives at, so the planner can draw it above that stop.
    const morning = deriveLegs(trip, resolveStays(trip, lookup))[1];
    expect(morning.toStopId).toBe(trip.days[1].stops[0].id);
  });

  it("keeps the simple stop-to-stop chain when no stays are known", () => {
    const trip = tripWith([["zurich"], ["lucerne", "chapel-bridge"]]);
    expect(deriveLegs(trip).map((l) => `${l.kind}:${l.fromSlug}>${l.toSlug}`)).toEqual([
      "stop:zurich>lucerne",
      "stop:lucerne>chapel-bridge",
    ]);
  });

  it("doesn't add a leg when the day already ends at its stay", () => {
    const trip = tripWith([["lauterbrunnen", "interlaken"], ["grindelwald"]]);
    const legs = deriveLegs(trip, resolveStays(trip, lookup));
    expect(legs.map((l) => `${l.kind}:${l.fromSlug}>${l.toSlug}`)).toEqual([
      "stop:lauterbrunnen>interlaken",
      "from-stay:interlaken>grindelwald",
    ]);
  });

  it("counts changes of stay", () => {
    expect(stayChanges([{ slug: "a", chosen: true }, { slug: "a", chosen: false }, null, { slug: "b", chosen: true }, null])).toBe(1);
  });

  it("prices nights at the chosen stay", () => {
    let trip = tripWith([["zurich"], ["lauterbrunnen"]]);
    trip = applyStays(trip, ["interlaken", null]);
    const places = new Map(tripPlaceSlugs(trip).map((s) => [s, getPlace(s)!] as [string, Place]));
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "CHF" });
    expect(budget.categories.accommodation.lines.map((l) => l.label)).toEqual(["Night 1 · Interlaken"]);
  });
});

describe("stay suggestions", () => {
  it("moves less, and travels no more, than staying wherever each day happens to end", async () => {
    // Day trips in the Jungfrau region: ending each day in a different village means a new hotel every night.
    const trip = tripWith([["interlaken"], ["lauterbrunnen"], ["grindelwald"], ["wengen"], ["murren"]]);
    const plan = await suggestStays(trip);
    expect(plan.nights).toHaveLength(4);
    expect(plan.suggested.changes).toBeLessThan(plan.current.changes);
    const total = (p: { travelMin: number; changes: number }) => p.travelMin + p.changes * CHECKOUT_MINUTES;
    expect(total(plan.suggested)).toBeLessThanOrEqual(total(plan.current));
    // Demo routing is in use, and the plan says so.
    expect(plan.usesEstimates).toBe(true);
    expect(slugsByDay(trip)).toEqual([["interlaken"], ["lauterbrunnen"], ["grindelwald"], ["wengen"], ["murren"]]);
  });

  it("keeps nights the traveller picked", async () => {
    let trip = tripWith([["zurich"], ["lauterbrunnen"], ["grindelwald"]]);
    trip = setStay(trip, trip.days[0].id, "lucerne");
    const plan = await suggestStays(trip);
    expect(plan.nights[0]).toMatchObject({ slug: "lucerne", locked: true });
    expect(plan.notes.join(" ")).toMatch(/picked the stay yourself/);
  });
});
