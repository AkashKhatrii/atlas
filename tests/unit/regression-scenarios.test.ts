/**
 * Itinerary-quality regression scenarios A–D. Standard planning runs deterministically on the catalogue; the
 * AI path replays a real model draft through repair and validation with live-like journey times.
 *
 * Set ATLAS_REGRESSION_PHASE=before|after to write benchmarks/regression-<phase>.json for comparison.
 */
import { afterAll, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildTripProfile } from "@/features/ai/planner/profile";
import { repairProposedDays } from "@/features/ai/planner/repair";
import { validateProposedItinerary } from "@/features/ai/planner/validate";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { planTrip, type PlanResult } from "@/features/planning/engine";
import { isMajorExcursion } from "@/features/planning/metadata";
import { createTravelLookup, estimateTravel, travelKey } from "@/features/planning/travel";
import type { DayPlan, TravelEstimate, TripRequest } from "@/features/planning/types";
import type { QualityReport } from "@/features/planning/types";
import { SWISS_COMPACT_DAYS, SWISS_COMPACT_ROUTE, SWISS_DAYS, SWISS_INPUT, SWISS_LIVE_MINUTES, SWISS_ROUTE } from "./regression-scenarios.fixture";

const places = listPlaces();
const countryNames = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const common = { travelers: 2, mode: "transit" as const, pace: "balanced" as const, walkingTolerance: "moderate" as const, interests: [] as string[], firstVisit: true };

const SCENARIOS: { id: string; label: string; request: TripRequest }[] = [
  { id: "A-switzerland-8", label: "A. Switzerland, 8 days, Zurich to Zurich", request: { ...common, countries: ["CH"], days: 8, arrivalPlace: "zurich", departurePlace: "zurich" } as TripRequest },
  { id: "B-italy-9", label: "B. Italy, 9 days, first visit", request: { ...common, countries: ["IT"], days: 9, startDate: "2027-05-10" } as TripRequest },
  { id: "C-uae-6", label: "C. Dubai and Abu Dhabi, 6 days", request: { ...common, countries: ["AE"], days: 6, startDate: "2027-11-20", arrivalPlace: "dubai", departurePlace: "dubai" } as TripRequest },
  { id: "D-short-4", label: "D. Netherlands, 4 days, nearby towns", request: { ...common, countries: ["NL"], days: 4, startDate: "2027-05-01", arrivalPlace: "amsterdam", departurePlace: "amsterdam" } as TripRequest },
];

function summarize(days: DayPlan[], quality: QualityReport) {
  const stays = days.slice(0, -1).map((d) => d.stay?.slug ?? d.base.slug);
  return {
    score: quality.score,
    status: quality.status,
    hotelChanges: stays.slice(1).filter((s, i) => s !== stays[i]).length,
    maxMajorsPerDay: Math.max(0, ...days.map((d) => d.stops.filter(isMajorExcursion).length)),
    issues: [...new Set(quality.issues.map((i) => `${i.severity}:${i.code}`))].sort(),
    days: days.map((d) => `${d.dayIndex + 1}. ${d.base.name}${d.stay && d.stay.slug !== d.base.slug ? ` → ${d.stay.name}` : ""}: ${d.stops.map((s) => s.name).join(", ") || "—"} (${d.visitHours} h visits, ${d.travelMin} min travel)`),
  };
}

const report: Record<string, unknown> = {};

afterAll(() => {
  const phase = process.env.ATLAS_REGRESSION_PHASE;
  if (phase !== "before" && phase !== "after") return;
  writeFileSync(path.join(process.cwd(), "benchmarks", `regression-${phase}.json`), `${JSON.stringify(report, null, 2)}\n`);
});

describe.each(SCENARIOS)("standard planning: $label", ({ id, label, request }) => {
  const result: PlanResult = planTrip(request, places, countryNames);
  const summary = summarize(result.plan.days, result.quality);
  report[id] = { label, ...summary };

  it("never combines two major excursions on one day", () => {
    expect(summary.maxMajorsPerDay).toBeLessThanOrEqual(1);
  });

  it("does not plan a major excursion on the arrival or departure day when times are unknown", () => {
    const edges = [result.plan.days[0], result.plan.days.at(-1)!];
    for (const day of edges) expect(day.stops.filter(isMajorExcursion).map((s) => s.slug)).toEqual([]);
  });

  it("never repeats an attraction", () => {
    const slugs = result.plan.days.flatMap((d) => d.stops.filter((s) => s.kind === "attraction").map((s) => s.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("AI profile: arrival and departure", () => {
  it("chooses destination gateways when neither city is given", async () => {
    const { profile } = await buildTripProfile({ ...SWISS_INPUT, countries: ["IT"], days: 9, arrivalPlace: undefined, departurePlace: undefined }, places);
    expect(profile.request.arrival?.slug).toBe("rome");
    expect(profile.request.departure?.slug).toBe("rome");
  });

  it("assumes a return trip when only the arrival city is given", async () => {
    const { profile } = await buildTripProfile({ ...SWISS_INPUT, departurePlace: undefined }, places);
    expect(profile.request.departure?.slug).toBe("zurich");
  });
});

function liveLookup() {
  const overrides = new Map<string, TravelEstimate>();
  for (const [a, b, minutes] of SWISS_LIVE_MINUTES) {
    for (const [from, to] of [[a, b], [b, a]]) {
      const estimate = estimateTravel(getPlace(from)!, getPlace(to)!, "transit");
      overrides.set(travelKey(from, to, "transit"), { ...estimate, durationMin: minutes, verification: "provider", provider: "fixture", journey: undefined });
    }
  }
  return createTravelLookup(overrides);
}

describe("AI path: Switzerland draft (Lucerne → Zermatt → Lauterbrunnen)", async () => {
  const { profile } = await buildTripProfile(SWISS_INPUT, places);
  const travel = liveLookup();
  const repaired = repairProposedDays({ proposedDays: SWISS_DAYS, route: SWISS_ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
  const after = validateProposedItinerary({ proposedDays: repaired.days, route: SWISS_ROUTE, profile, places, countryNames, travel, priorIssues: repaired.issues });
  report["A-ai-draft"] = { label: "A (AI). Live model draft after repair", ...summarize(after.dayPlans, after.quality), changes: repaired.changes };
  const slugsOn = (i: number) => repaired.days[i].stops.map((s) => s.slug);

  it("sees the Matterhorn through Gornergrat instead of as a second stop", () => {
    expect(repaired.days.flatMap((d) => d.stops.map((s) => s.slug))).not.toContain("matterhorn");
    expect(slugsOn(3)).toContain("gornergrat");
  });

  it("keeps Jungfraujoch on a day of its own", () => {
    const day = repaired.days.find((d) => d.stops.some((s) => s.slug === "jungfraujoch"))!;
    expect(day.stops.map((s) => getPlace(s.slug)!).filter(isMajorExcursion)).toHaveLength(1);
  });

  it("does not pack a lake and a summit with three hours of travel into one day", () => {
    expect(after.issues.filter((i) => i.dayIndex === 6 && ["late-finish", "heavy-travel", "rushed-day"].includes(i.code))).toEqual([]);
  });

  it("counts the Zurich → Lucerne journey on the arrival day", () => {
    expect(after.dayPlans[0].travelMin).toBeGreaterThanOrEqual(60);
  });

  it("offers a weather backup for a summit excursion", () => {
    const stop = repaired.days.flatMap((d) => d.stops).find((s) => s.slug === "jungfraujoch")!;
    expect(stop.tip ?? "").toMatch(/weather|cloud/i);
  });

  it("flags the transport burden of crossing to Zermatt and back", () => {
    expect(after.issues.map((i) => i.code)).toContain("transport-burden");
  });

  it("scores the compact Lucerne + Jungfrau route above the three-region route", () => {
    const compact = repairProposedDays({ proposedDays: SWISS_COMPACT_DAYS, route: SWISS_COMPACT_ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
    const compactQuality = validateProposedItinerary({ proposedDays: compact.days, route: SWISS_COMPACT_ROUTE, profile, places, countryNames, travel, priorIssues: compact.issues });
    report["A-ai-compact"] = { label: "A (AI). Lucerne + Jungfrau route, same days", ...summarize(compactQuality.dayPlans, compactQuality.quality) };
    expect(compactQuality.issues.map((i) => i.code)).not.toContain("transport-burden");
    expect(compactQuality.quality.score).toBeGreaterThan(after.quality.score);
  });
});
