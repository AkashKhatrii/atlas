import { describe, expect, it } from "vitest";
import { listPlaces } from "@/features/destinations/catalog";
import { shownDayText } from "@/features/itineraries/day-copy";
import { applyMissingPlaces, headlineMissingPlaces, mergeMissingExtras } from "@/features/planning/missing-places";
import type { Trip } from "@/features/itineraries/types";

const places = listPlaces();

function trip(stops: string[] = [], exclusions: string[] = []): Trip {
  return {
    id: "trip-1",
    name: "Lucerne",
    startDate: "2027-06-15",
    travelers: 2,
    defaultMode: "transit",
    legModes: {},
    days: [
      { id: "day-1", stay: "lucerne", stops: stops.map((slug, index) => ({ id: `stop-${index}`, placeSlug: slug })) },
      { id: "day-2", stay: "lucerne", stops: [] },
      { id: "day-3", stops: [] },
    ],
    expenses: [],
    preferences: { interests: [], exclusions, preferences: [] },
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
}

describe("missing must-visit places", () => {
  it("lists unused headline sights for the overnight city", () => {
    const missing = headlineMissingPlaces(trip(), places);
    expect(missing.map((place) => place.slug)).toContain("chapel-bridge");
    expect(missing.map((place) => place.slug)).not.toContain("matterhorn");
    expect(missing.every((place) => place.slug !== "lucerne")).toBe(true);
    expect(missing[0]?.fromSlug).toBe("lucerne");
  });

  it("omits a headline sight that is already a stop", () => {
    const missing = headlineMissingPlaces(trip(["chapel-bridge"]), places);
    expect(missing.map((place) => place.slug)).not.toContain("chapel-bridge");
  });

  it("omits places excluded by the trip preferences", () => {
    const missing = headlineMissingPlaces(trip([], ["religious"]), places);
    expect(missing.every((place) => !places.find((item) => item.slug === place.slug)?.religious)).toBe(true);
  });

  it("adds catalogue extras only when the AI proposes them", () => {
    const headlines = headlineMissingPlaces(trip(), places);
    const withExtras = mergeMissingExtras(headlines, [{ slug: "lion-monument", why: "A short Lucerne stop that fits beside the bridge." }], trip(), places);
    expect(withExtras.some((place) => place.slug === "lion-monument" && place.headline === false)).toBe(true);
    const withoutExtras = mergeMissingExtras(headlines, [], trip(), places);
    expect(withoutExtras.every((place) => place.headline)).toBe(true);
    expect(withoutExtras.some((place) => place.slug === "lion-monument")).toBe(false);
  });

  it("adds a chosen sight without changing the overnight city", () => {
    const result = applyMissingPlaces(trip(), places, {
      placements: [{ slug: "chapel-bridge", dayIndex: 0 }],
    });
    expect(result.trip.days[0]?.stay).toBe("lucerne");
    expect(result.trip.days[0]?.stops.map((stop) => stop.placeSlug)).toContain("chapel-bridge");
    expect(result.added).toEqual(["chapel-bridge"]);
    expect(result.dropped).toEqual([]);
  });

  it("does not drop a stop the traveller added", () => {
    const base = trip(["lion-monument"]);
    base.days[1]!.stops = base.days[0]!.stops;
    base.days[0]!.stops = [];
    base.days[1]!.stops[0]!.userAdded = true;
    const result = applyMissingPlaces(base, places, {
      placements: [{ slug: "chapel-bridge", dayIndex: 1, dropSlug: "lion-monument" }],
    });
    expect(result.trip.days[1]?.stops.map((stop) => stop.placeSlug)).toContain("lion-monument");
    expect(result.trip.days[1]?.stops.map((stop) => stop.placeSlug)).toContain("chapel-bridge");
  });

  it("does not drop a confirmed booking", () => {
    const base = trip();
    base.days[1]!.stops = [{ id: "booked", placeSlug: "lion-monument", reservation: { confirmed: true } }];
    const result = applyMissingPlaces(base, places, {
      placements: [{ slug: "chapel-bridge", dayIndex: 1, dropSlug: "lion-monument" }],
    });
    expect(result.trip.days[1]?.stops.map((stop) => stop.placeSlug)).toContain("lion-monument");
  });

  it("drops another stop only when the day would otherwise be too full", () => {
    const roomy = trip();
    roomy.days[1]!.stops = [{ id: "lion", placeSlug: "lion-monument" }];
    const kept = applyMissingPlaces(roomy, places, {
      placements: [{ slug: "chapel-bridge", dayIndex: 1, dropSlug: "lion-monument" }],
    });
    expect(kept.trip.days[1]?.stops.map((stop) => stop.placeSlug)).toEqual(expect.arrayContaining(["lion-monument", "chapel-bridge"]));
    expect(kept.dropped).toEqual([]);

    const full = trip();
    full.days[1]!.stops = [
      { id: "pilatus", placeSlug: "mount-pilatus" },
      { id: "rigi", placeSlug: "rigi" },
    ];
    const dropped = applyMissingPlaces(full, places, {
      placements: [{ slug: "chapel-bridge", dayIndex: 1, dropSlug: "rigi" }],
    });
    expect(dropped.added).toContain("chapel-bridge");
    expect(dropped.dropped.map((item) => item.slug)).toContain("rigi");
    expect(dropped.trip.days[1]?.stops.map((stop) => stop.placeSlug)).not.toContain("rigi");
  });

  it("leaves a sight off when it cannot fit the day", () => {
    const packedStops = ["chapel-bridge", "lion-monument", "lake-lucerne", "mount-pilatus", "rigi"];
    const packed = trip(packedStops);
    packed.days[1]!.stops = packedStops.map((slug, index) => ({ id: `day-2-${index}`, placeSlug: slug }));
    packed.days[2]!.stops = packedStops.map((slug, index) => ({ id: `day-3-${index}`, placeSlug: slug }));
    const result = applyMissingPlaces(packed, places, {
      placements: [{ slug: "swiss-museum-of-transport", dayIndex: 0 }],
    });
    expect(result.added).not.toContain("swiss-museum-of-transport");
    expect(result.rejected[0]?.slug).toBe("swiss-museum-of-transport");
    expect(result.trip.days.every((day) => !day.stops.some((stop) => stop.placeSlug === "swiss-museum-of-transport"))).toBe(true);
  });

  it("adds Harder Kulm on the Lauterbrunnen day even when the transfer day already holds Staubbach Falls", () => {
    const base: Trip = {
      ...trip(),
      name: "Switzerland",
      instructions: "Relaxed pace. Minimise walking.",
      days: [
        { id: "day-1", stay: "zurich", stops: [{ id: "zurich", placeSlug: "zurich" }] },
        { id: "day-2", stay: "lucerne", stops: [{ id: "lucerne", placeSlug: "lucerne" }] },
        { id: "day-3", stay: "lauterbrunnen", stops: [{ id: "staubbach", placeSlug: "staubbach-falls" }] },
        { id: "day-4", stay: "lauterbrunnen", stops: [{ id: "jungfrau", placeSlug: "jungfraujoch" }] },
        { id: "day-5", stops: [] },
      ],
    };
    const result = applyMissingPlaces(base, places, {
      placements: [{ slug: "harder-kulm", dayIndex: 2 }],
    });
    expect(result.rejected).toEqual([]);
    expect(result.added).toEqual(["harder-kulm"]);
    expect(result.trip.days.flatMap((day) => day.stops.map((stop) => stop.placeSlug))).toContain("harder-kulm");
    expect(result.trip.days.map((day) => day.stay)).toEqual(["zurich", "lucerne", "lauterbrunnen", "lauterbrunnen", undefined]);
  });

  it("rewrites the day summary when Ba Na Hills replaces My Son", () => {
    const base: Trip = {
      ...trip(),
      name: "Vietnam",
      startDate: "2027-03-10",
      days: [
        { id: "day-1", stay: "hoi-an", stops: [{ id: "bridge", placeSlug: "japanese-covered-bridge" }] },
        {
          id: "day-2",
          stay: "hoi-an",
          summary: "Explore Hoi An Ancient Town. Take a half-day trip to My Son Sanctuary.",
          aiNote: "Explore Hoi An Ancient Town. Take a half-day trip to My Son Sanctuary.",
          stops: [{ id: "myson", placeSlug: "my-son" }],
        },
        { id: "day-3", stops: [] },
      ],
    };
    const result = applyMissingPlaces(base, places, {
      placements: [{ slug: "ba-na-hills", dayIndex: 1, dropSlug: "my-son" }],
    });
    const day = result.trip.days[1]!;
    expect(result.added).toContain("ba-na-hills");
    expect(day.stops.map((stop) => stop.placeSlug)).toContain("ba-na-hills");
    expect(day.stops.map((stop) => stop.placeSlug)).not.toContain("my-son");
    expect(day.summary?.toLowerCase()).toContain("bà nà hills");
    expect(day.summary?.toLowerCase()).not.toContain("my son");
    expect(day.aiNote?.toLowerCase()).not.toContain("my son");
  });

  it("hides a saved day summary that still names a removed stop", () => {
    const day = {
      id: "day-2",
      stay: "hoi-an",
      summary: "Explore Hoi An Ancient Town. Take a half-day trip to My Son Sanctuary.",
      stops: [{ id: "bana", placeSlug: "ba-na-hills" }],
    };
    const shown = shownDayText(day.summary, day, places, (slug) => places.find((place) => place.slug === slug)?.name);
    expect(shown?.toLowerCase()).toContain("bà nà hills");
    expect(shown?.toLowerCase()).not.toContain("my son");
  });

  it("does not change the trip object it was given", () => {
    const base = trip();
    const before = structuredClone(base);
    applyMissingPlaces(base, places, { placements: [{ slug: "chapel-bridge", dayIndex: 1 }] });
    expect(base).toEqual(before);
  });
});
