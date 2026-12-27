import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { buildDraftTrip, shortestOrder, splitDays, type DraftAnswers } from "@/features/itineraries/draft";
import { tripSchema } from "@/lib/validation/trip";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const answers = (overrides: Partial<DraftAnswers> = {}): DraftAnswers => ({
  countries: ["CH"],
  days: 6,
  startDate: "2027-06-14",
  travelers: 2,
  mode: "transit",
  pace: "balanced",
  interests: [],
  ...overrides,
});

describe("splitDays", () => {
  it("spreads days evenly, extra days first", () => {
    expect(splitDays(7, 3)).toEqual([3, 2, 2]);
    expect(splitDays(4, 2)).toEqual([2, 2]);
  });
});

describe("shortestOrder", () => {
  it("orders three bases without back-tracking", () => {
    const pick = (slug: string) => ({ slug, coordinates: getPlace(slug)!.coordinates });
    const order = shortestOrder([pick("hallstatt"), pick("interlaken"), pick("zurich")]).map((p) => p.slug);
    expect([order, [...order].reverse()]).toContainEqual(["hallstatt", "zurich", "interlaken"]);
  });
});

describe("buildDraftTrip", () => {
  it("doesn't put two half-day excursions on one balanced day", () => {
    const { trip } = buildDraftTrip(answers(), listPlaces(), names);
    for (const day of trip.days) {
      const hours = day.stops
        .map((s) => getPlace(s.placeSlug)!)
        .filter((p) => p.kind === "attraction")
        .reduce((sum, p) => sum + Math.min(p.recommendedDuration?.minHours ?? 2, 8), 0);
      if (day.stops.length > 1) expect(hours).toBeLessThanOrEqual(7);
    }
  });

  it("builds a valid trip with the requested days, stays and only curated places", () => {
    const { trip, warnings } = buildDraftTrip(answers(), listPlaces(), names);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.days).toHaveLength(6);
    expect(trip.name).toBe("Switzerland in June");
    expect(warnings.every((w) => !/wasn't room/.test(w))).toBe(true);

    const slugs = trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug));
    expect(slugs.length).toBeGreaterThan(6);
    const repeated = slugs.filter((slug, index) => slugs.indexOf(slug) !== index);
    expect(repeated.every((slug) => slug === "zurich")).toBe(true);
    for (const slug of slugs) expect(getPlace(slug)?.countryCode).toBe("CH");

    // Every night but the last has a stay in a curated town.
    trip.days.slice(0, -1).forEach((d) => expect(getPlace(d.stay!)?.kind).toBe("destination"));
    expect(trip.days.at(-1)!.stay).toBeUndefined();
  });

  it("respects the pace", () => {
    const relaxed = buildDraftTrip(answers({ pace: "relaxed" }), listPlaces(), names).trip;
    const packed = buildDraftTrip(answers({ pace: "packed" }), listPlaces(), names).trip;
    expect(Math.max(...relaxed.days.map((d) => d.stops.length))).toBeLessThanOrEqual(4);
    expect(Math.max(...packed.days.map((d) => d.stops.length))).toBeLessThanOrEqual(5);
    const count = (t: typeof relaxed) => t.days.reduce((n, d) => n + d.stops.length, 0);
    expect(count(packed)).toBeGreaterThanOrEqual(count(relaxed));
  });

  it("leans toward chosen interests", () => {
    const { trip } = buildDraftTrip(answers({ interests: ["mountain", "viewpoint"], pace: "packed" }), listPlaces(), names);
    const categories = trip.days.flatMap((d) => d.stops.map((s) => getPlace(s.placeSlug)!.category));
    expect(categories.filter((c) => c === "mountain" || c === "viewpoint" || c === "nature").length).toBeGreaterThan(1);
  });

  it("includes a beach base when beaches are an interest, even far from the cities", () => {
    const { trip } = buildDraftTrip(answers({ countries: ["TH"], days: 10, startDate: "2027-01-10", interests: ["beach"] }), listPlaces(), names);
    const stays = trip.days.flatMap((d) => (d.stay ? [getPlace(d.stay)!] : []));
    expect(stays.some((p) => p.category === "beach")).toBe(true);
  });

  it("visits every chosen country when there is room", () => {
    const { trip, warnings } = buildDraftTrip(answers({ countries: ["CH", "IT"], days: 8 }), listPlaces(), names);
    const countries = new Set(trip.days.flatMap((d) => d.stops.map((s) => getPlace(s.placeSlug)!.countryCode)));
    expect(countries).toEqual(new Set(["CH", "IT"]));
    expect(warnings.every((w) => !/wasn't room/.test(w))).toBe(true);
  }, 15000);

  it("says so when a country doesn't fit", () => {
    const { warnings } = buildDraftTrip(answers({ countries: ["CH", "IT", "FR"], days: 2 }), listPlaces(), names);
    expect(warnings.join(" ")).toMatch(/wasn't room/);
  });

  it("names undated trips by length", () => {
    const { trip } = buildDraftTrip(answers({ startDate: null, days: 4 }), listPlaces(), names);
    expect(trip.name).toBe("Switzerland · 4 days");
    expect(trip.startDate).toBeNull();
  });
});
