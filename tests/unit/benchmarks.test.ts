/**
 * Destination benchmark suite. The same invariants run for every destination; per-destination lines only
 * state what the brief asked for (for example "more than one base"), never a rule about that place.
 *
 * Metrics are written to benchmarks/results.json when ATLAS_BENCH_WRITE=1, so the report can be regenerated.
 */
import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { planTrip, type PlanResult } from "@/features/planning/engine";
import type { TripRequest } from "@/features/planning/types";

const places = listPlaces();
const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));

const common = { travelers: 2, mode: "transit" as const, pace: "balanced" as const, walkingTolerance: "moderate" as const, interests: [] as string[] };

interface Benchmark {
  id: string;
  label: string;
  request: TripRequest;
  /** Structural expectations from the brief, phrased generically. */
  expect: (result: PlanResult, metrics: Metrics) => void;
}

interface Metrics {
  status: string;
  score: number;
  days: number;
  stops: number;
  bases: number;
  baseChanges: number;
  travelMin: number;
  criticalOrHigh: number;
  issueCodes: string[];
  openDataStops: number;
  stopsWithHours: number;
  duplicateAttractions: number;
}

const BENCHMARKS: Benchmark[] = [
  {
    id: "italy-9",
    label: "Italy, 9 days: Rome, Florence, Venice",
    request: { ...common, countries: ["IT"], days: 9, startDate: "2027-05-10", arrivalPlace: "rome", departurePlace: "venice", firstVisit: true, interests: [] } as TripRequest,
    expect: (_, m) => expect(m.bases).toBeGreaterThanOrEqual(2),
  },
  {
    id: "switzerland-8",
    label: "Switzerland, 8 days: Zurich, Lucerne, Jungfrau region",
    request: { ...common, countries: ["CH"], days: 8, startDate: "2027-06-14", arrivalPlace: "zurich", departurePlace: "zurich", interests: ["mountain", "lake"] } as TripRequest,
    expect: (_, m) => expect(m.bases).toBeGreaterThanOrEqual(2),
  },
  {
    id: "dubai-abu-dhabi-6",
    label: "Dubai and Abu Dhabi, 6 days, museums excluded",
    request: { ...common, countries: ["AE"], days: 6, startDate: "2027-11-20", arrivalPlace: "dubai", departurePlace: "dubai", interests: ["beach", "nature"], exclusions: ["museum"] } as TripRequest,
    expect: (result) => {
      const museums = result.plan.days.flatMap((d) => d.stops).filter((s) => s.category === "museum");
      expect(museums).toEqual([]);
    },
  },
  {
    id: "thailand-10",
    label: "Thailand, 10 days: Bangkok, north, beach",
    request: { ...common, countries: ["TH"], days: 10, startDate: "2027-01-15", arrivalPlace: "bangkok", departurePlace: "bangkok", interests: ["beach"] } as TripRequest,
    expect: (_, m) => expect(m.bases).toBeGreaterThanOrEqual(2),
  },
  {
    id: "japan-12",
    label: "Japan, 12 days: Tokyo, Kyoto (discovered destination)",
    request: { ...common, countries: ["JP"], days: 12, startDate: "2027-04-03", arrivalPlace: "tokyo", departurePlace: "tokyo" } as TripRequest,
    expect: (_, m) => expect(m.bases).toBeGreaterThanOrEqual(2),
  },
  {
    // Not one of the six benchmark destinations, and never curated: it runs entirely on discovered data.
    id: "iceland-7-unseen",
    label: "Demonstration, Iceland, 7 days (never curated)",
    request: { ...common, countries: ["IS"], days: 7, startDate: "2027-07-10", arrivalPlace: "reykjavik", departurePlace: "keflavik", interests: ["nature"] } as TripRequest,
    expect: (_, m) => expect(m.openDataStops).toBeGreaterThan(0),
  },
  {
    id: "netherlands-4",
    label: "Netherlands, 4 days: one base",
    request: { ...common, countries: ["NL"], days: 4, startDate: "2027-05-01", arrivalPlace: "amsterdam", departurePlace: "amsterdam", stayStyle: "one-base" } as TripRequest,
    expect: (_, m) => expect(m.baseChanges).toBe(0),
  },
];

function metricsOf(result: PlanResult): Metrics {
  const days = result.plan.days;
  const stops = days.flatMap((d) => d.stops);
  const attractions = stops.filter((s) => s.kind === "attraction").map((s) => s.slug);
  const stays = days.slice(0, -1).map((d) => d.stay?.slug ?? d.base.slug);
  return {
    status: result.quality.status,
    score: result.quality.score,
    days: days.length,
    stops: stops.length,
    bases: new Set(days.map((d) => d.base.slug)).size,
    baseChanges: stays.slice(1).filter((s, i) => s !== stays[i]).length,
    travelMin: result.quality.totalTravelMin,
    criticalOrHigh: result.quality.issues.filter((i) => i.severity === "critical" || i.severity === "high").length,
    issueCodes: [...new Set(result.quality.issues.map((i) => `${i.severity}:${i.code}`))],
    openDataStops: stops.filter((s) => s.sourceReliability === "open-data").length,
    stopsWithHours: stops.filter((s) => s.openingHours).length,
    duplicateAttractions: attractions.length - new Set(attractions).size,
  };
}

const results: Record<string, Metrics & { label: string }> = {};

describe.each(BENCHMARKS)("benchmark: $label", (benchmark) => {
  const result = planTrip(benchmark.request, places, names);
  const metrics = metricsOf(result);
  results[benchmark.id] = { label: benchmark.label, ...metrics };

  it("produces a plan with stops on the days that have sights", () => {
    expect(metrics.days).toBe(benchmark.request.days);
    expect(metrics.stops).toBeGreaterThan(0);
  });

  it("lists every stop in a requested country", () => {
    const codes = new Set(benchmark.request.countries);
    for (const day of result.plan.days) expect(codes.has(day.base.countryCode)).toBe(true);
  });

  it("never repeats an attraction or schedules a nested part as its own stop", () => {
    expect(metrics.duplicateAttractions).toBe(0);
  });

  it("never reads as ready while a critical or high issue is open", () => {
    if (metrics.criticalOrHigh > 0) expect(result.trip.validation?.status).not.toBe("ready");
  });

  it("never reads as ready while opening hours are unknown for its stops", () => {
    if (metrics.stopsWithHours < metrics.stops) expect(result.trip.validation?.status).not.toBe("ready");
  });

  it("states its open-data stops honestly", () => {
    if (metrics.openDataStops > 0) expect(result.quality.issues.some((i) => i.code === "hours-unknown") || metrics.stopsWithHours === metrics.stops).toBe(true);
  });

  it("meets the brief's structural expectations", () => {
    benchmark.expect(result, metrics);
  });
});

// Known open issue, kept visible rather than hidden: base selection rewards destinations that add coverage, so
// Italy currently gets five overnight bases for a three-city brief. Fixing it needs base selection to cost each
// extra base against the sightseeing it displaces (see the benchmark report).
it.todo("italy-9: plans no more overnight bases than the three cities asked for (currently five)");

describe("benchmark report", () => {
  it("writes metrics when requested", () => {
    if (process.env.ATLAS_BENCH_WRITE !== "1") return;
    const file = path.join(process.cwd(), "benchmarks", "results.json");
    writeFileSync(file, `${JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), results }, null, 2)}\n`);
  });
});
