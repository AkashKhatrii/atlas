import { describe, expect, it } from "vitest";
import { getCountry, listPlaces } from "@/features/destinations/catalog";
import { dedupeRecords, inferArchetypes, popularityFromSitelinks, toDiscoveredPlace, type DiscoveredRecord } from "@/features/destinations/discovery";
import { countryArchetypes } from "@/features/planning/archetypes";
import { planTrip } from "@/features/planning/engine";
import { listCountries } from "@/features/destinations/catalog";

const rec = (over: Partial<DiscoveredRecord> & { wikidataId: string; label: string; lat: number; lng: number }): DiscoveredRecord => ({
  kind: "attraction",
  category: "landmark",
  sitelinks: 20,
  ...over,
});

describe("discovered places", () => {
  it("maps a record to a planner place without inventing editorial fields", () => {
    const place = toDiscoveredPlace(rec({ wikidataId: "Q1", label: "Kiyomizu-dera", lat: 34.99, lng: 135.78, religious: true, sitelinks: 70 }), "JP", "Japan", new Set(), "2026-12-22");
    expect(place).toMatchObject({
      slug: "jp-kiyomizu-dera",
      countryCode: "JP",
      kind: "attraction",
      religious: true,
      sourceReliability: "open-data",
      editorialPriority: 1,
      facts: { wikidataId: "Q1", retrievedAt: "2026-12-22" },
    });
    // No ATLAS-checked data: durations, hours and prices stay absent.
    expect(place.recommendedDuration).toBeUndefined();
    expect(place.openingHours).toBeUndefined();
    expect(place.admission).toEqual([]);
  });

  it("gives colliding names distinct, stable slugs", () => {
    const taken = new Set<string>();
    const a = toDiscoveredPlace(rec({ wikidataId: "Q10", label: "Park", lat: 1, lng: 1 }), "JP", "Japan", taken);
    const b = toDiscoveredPlace(rec({ wikidataId: "Q11", label: "Park", lat: 5, lng: 5 }), "JP", "Japan", taken);
    expect(a.slug).toBe("jp-park");
    expect(b.slug).toBe("jp-park-q11");
  });

  it("keeps popularity on the planner's 0-100 scale", () => {
    expect(popularityFromSitelinks(1)).toBeGreaterThanOrEqual(0);
    expect(popularityFromSitelinks(1_000_000)).toBeLessThanOrEqual(100);
    expect(popularityFromSitelinks(100)).toBeGreaterThan(popularityFromSitelinks(10));
  });
});

describe("dedupeRecords", () => {
  it("keeps one record per Wikidata item, the better attested", () => {
    const kept = dedupeRecords([rec({ wikidataId: "Q5", label: "Osaka Castle", lat: 34.68, lng: 135.53, sitelinks: 10 }), rec({ wikidataId: "Q5", label: "Osaka Castle", lat: 34.68, lng: 135.53, sitelinks: 50 })]);
    expect(kept).toHaveLength(1);
    expect(kept[0].sitelinks).toBe(50);
  });

  it("merges same-named records within about 1.5 km, such as a station and its town", () => {
    const kept = dedupeRecords([
      rec({ wikidataId: "Q20", label: "Nara", lat: 34.685, lng: 135.8, sitelinks: 90 }),
      rec({ wikidataId: "Q21", label: "Nara", lat: 34.69, lng: 135.81, sitelinks: 5 }),
    ]);
    expect(kept.map((r) => r.wikidataId)).toEqual(["Q20"]);
  });

  it("keeps same-named records that are far apart", () => {
    const kept = dedupeRecords([
      rec({ wikidataId: "Q30", label: "Springfield", lat: 39.8, lng: -89.6, sitelinks: 40 }),
      rec({ wikidataId: "Q31", label: "Springfield", lat: 44.0, lng: -123.0, sitelinks: 40 }),
    ]);
    expect(kept).toHaveLength(2);
  });
});

describe("inferArchetypes", () => {
  it("recognises a compact city cluster from its data, not from a country list", () => {
    const cities = ["Alpha", "Beta", "Gamma"].map((label, i) => rec({ wikidataId: `Q${100 + i}`, label, lat: 48 + i * 0.1, lng: 2 + i * 0.1, kind: "city", category: "city", settlementType: "city" }));
    const archetypes = inferArchetypes(cities);
    expect(archetypes).toContain("urban-cultural");
    expect(archetypes).toContain("compact-rail");
    expect(archetypes).not.toContain("long-distance");
  });

  it("reads a long, island-scattered footprint as multi-region and island travel", () => {
    const spread = [
      rec({ wikidataId: "Q200", label: "North", lat: 45.4, lng: 141.9, kind: "city", category: "city" }),
      rec({ wikidataId: "Q201", label: "Southwest", lat: 24.3, lng: 123.9, kind: "city", category: "city" }),
      rec({ wikidataId: "Q202", label: "Isle A", lat: 26.2, lng: 127.7, island: true, category: "beach" }),
      rec({ wikidataId: "Q203", label: "Isle B", lat: 27.1, lng: 128.9, island: true, category: "beach" }),
    ];
    const archetypes = inferArchetypes(spread);
    expect(archetypes).toEqual(expect.arrayContaining(["long-distance", "large-multi-region", "island"]));
    expect(archetypes).not.toContain("compact-rail");
  });

  it("needs several mountains before calling a destination alpine", () => {
    const one = inferArchetypes([rec({ wikidataId: "Q300", label: "Peak", lat: 46, lng: 8, category: "mountain" })]);
    expect(one).not.toContain("alpine");
    const many = inferArchetypes(Array.from({ length: 5 }, (_, i) => rec({ wikidataId: `Q${310 + i}`, label: `Peak ${i}`, lat: 46 + i * 0.01, lng: 8, category: "mountain" })));
    expect(many).toContain("alpine");
  });
});

describe("discovered countries in the catalogue", () => {
  it("lists Japan as a live country, priced in its own currency, with discovered places", () => {
    const japan = getCountry("JP");
    expect(japan).toMatchObject({ name: "Japan", currency: "JPY", status: "live" });
    const places = listPlaces().filter((p) => p.countryCode === "JP");
    expect(places.length).toBeGreaterThan(50);
    expect(places.every((p) => p.sourceReliability === "open-data")).toBe(true);
    expect(places.find((p) => p.slug === "jp-tokyo")).toMatchObject({ kind: "destination", settlementType: "city" });
  });

  it("uses the inferred archetypes for a discovered country and the curated table for curated ones", () => {
    expect(countryArchetypes("JP")).toEqual(expect.arrayContaining(["long-distance", "urban-cultural"]));
    expect(countryArchetypes("CH")).toEqual(expect.arrayContaining(["alpine", "compact-rail"]));
  });

  it("never lists a discovered country twice", () => {
    const codes = listCountries().map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("planning uncurated countries", () => {
  const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
  const request = { travelers: 2, mode: "transit" as const, pace: "balanced" as const, interests: [], startDate: "2027-04-03" };

  it("plans a discovered destination, and never calls it ready while opening hours are unknown", () => {
    const result = planTrip({ ...request, countries: ["JP"], days: 10, arrivalPlace: "tokyo", departurePlace: "tokyo" } as never, listPlaces(), names);
    const stops = result.plan.days.reduce((sum, day) => sum + day.stops.length, 0);
    expect(stops).toBeGreaterThan(10);
    expect(result.plan.days.every((day) => day.base.countryCode === "JP")).toBe(true);
    expect(result.quality.status).toBe("incomplete");
    expect(result.trip.validation?.status).not.toBe("ready");
  });

  it("refuses to call an empty plan ready", () => {
    // Kenya has no curated catalogue and no discovery snapshot, so ATLAS can place nothing.
    const result = planTrip({ ...request, countries: ["KE"], days: 5 } as never, listPlaces(), names);
    expect(result.plan.days.reduce((sum, day) => sum + day.stops.length, 0)).toBe(0);
    expect(result.quality.issues.some((i) => i.code === "empty-plan" && i.severity === "critical")).toBe(true);
    expect(result.quality.status).toBe("needs-attention");
    expect(result.quality.score).toBeLessThanOrEqual(59);
    expect(result.trip.validation?.status).not.toBe("ready");
  });
});
