import { describe, expect, it } from "vitest";
import { buildTripProfile } from "@/features/ai/planner/profile";
import { buildRationale, sanitizeSummary } from "@/features/ai/planner/rationale";
import { planSkeleton, repairProposedDays } from "@/features/ai/planner/repair";
import { validateProposedItinerary } from "@/features/ai/planner/validate";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { deriveLegs } from "@/features/itineraries/operations";
import { resolveStays } from "@/features/itineraries/stays";
import { buildTripTimeline, LATEST_DINNER, type TimelineLeg } from "@/features/itineraries/timeline";
import type { Trip } from "@/features/itineraries/types";
import { dayDate } from "@/features/itineraries/operations";
import { createTravelLookup, estimateTravel } from "@/features/planning/travel";
import { summarizeTravel } from "@/features/transport/totals";
import { tripSchema } from "@/lib/validation/trip";
import { BEFORE, INPUT, ROUTE } from "./italy-benchmark.fixture";

const places = listPlaces();
const countryNames = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));

async function setup() {
  const { profile } = await buildTripProfile(INPUT, places);
  const travel = createTravelLookup();
  return { profile, travel };
}

function legsFor(trip: Trip): TimelineLeg[] {
  const stays = resolveStays(trip, getPlace);
  return deriveLegs(trip, stays).map((leg) => {
    const estimate = estimateTravel(getPlace(leg.fromSlug)!, getPlace(leg.toSlug)!, leg.mode);
    return { leg, route: { durationMin: estimate.durationMin, distanceKm: estimate.distanceKm, verification: "demo" as const, journey: estimate.journey, basis: "estimated" as const } };
  });
}

describe("Italy 9-day benchmark", () => {
  it("before: the raw AI draft is flagged, not passed as ready", async () => {
    const { profile, travel } = await setup();
    const before = validateProposedItinerary({ proposedDays: BEFORE, route: ROUTE, profile, places, countryNames, travel });
    const codes = new Set(before.issues.map((i) => i.code));
    expect(codes).toContain("repeated-attraction");
    expect(codes).toContain("nested-double-count");
    expect(codes).toContain("closed-day");
    expect(before.quality.status).toBe("needs-attention");
    expect(before.quality.score).toBeLessThanOrEqual(59);
  });

  it("after: repair fixes stays, duplicates, nesting, transfer and departure days", async () => {
    const { profile, travel } = await setup();
    const repaired = repairProposedDays({ proposedDays: BEFORE, route: ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
    const after = validateProposedItinerary({ proposedDays: repaired.days, route: ROUTE, profile, places, countryNames, travel, priorIssues: repaired.issues });
    const slugs = repaired.days.map((d) => d.stops.map((s) => s.slug));

    // Nights follow the brief exactly.
    expect(repaired.days.map((d) => d.staySlug)).toEqual(["rome", "rome", "rome", "florence", "florence", "florence", "venice", "venice", null]);
    // Pisa is a day trip from Florence, not a base.
    expect(repaired.days[5].baseSlug).toBe("florence");
    // No attraction twice; the Sistine Chapel is part of the Vatican Museums visit.
    const attractions = slugs.flat().filter((s) => getPlace(s)?.kind === "attraction");
    expect(new Set(attractions).size).toBe(attractions.length);
    expect(attractions).not.toContain("sistine-chapel");
    expect(attractions).toContain("vatican-museums");
    // Nothing planned on a day it's closed (the Duomo on Sunday, the Uffizi on Monday).
    expect(after.issues.filter((i) => i.code === "closed-day")).toEqual([]);
    // Departure day with no departure time stays light.
    expect(repaired.days[8].stops.every((s) => (getPlace(s.slug)?.recommendedDuration?.minHours ?? 1) < 2.5)).toBe(true);
    for (const code of ["repeated-attraction", "duplicate-stop", "nested-double-count", "same-attraction", "excursion-on-transfer-day", "overloaded-transfer-day"]) {
      expect(after.issues.filter((i) => i.code === code)).toEqual([]);
    }
    expect(after.issues.filter((i) => i.severity === "critical")).toEqual([]);
    expect(after.quality.score).toBeGreaterThan(70);
    expect(repaired.changes.some((c) => /Sistine Chapel/.test(c))).toBe(true);
    expect(() => tripSchema.parse(after.trip)).not.toThrow();
  });

  it("transfer days use realistic train journeys and sightseeing comes after arrival", async () => {
    const { profile, travel } = await setup();
    const skeleton = planSkeleton(ROUTE, profile.request, places, travel);
    const transfers = skeleton.filter((d) => d.journey && d.role === "transfer");
    expect(transfers.map((d) => [d.dayIndex, d.journey!.from, d.journey!.to])).toEqual([
      [3, "Rome", "Florence"],
      [6, "Florence", "Venice"],
    ]);
    for (const d of transfers) {
      expect(d.journey!.mode).toBe("high-speed-rail");
      expect(d.journey!.doorToDoorMin).toBeLessThan(180);
      expect(d.journey!.onboardMin).toBeLessThan(d.journey!.doorToDoorMin);
    }

    const repaired = repairProposedDays({ proposedDays: BEFORE, route: ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
    const { trip } = validateProposedItinerary({ proposedDays: repaired.days, route: ROUTE, profile, places, countryNames, travel });
    const legs = legsFor(trip);
    const days = buildTripTimeline({ trip, place: getPlace, legs, stays: resolveStays(trip, getPlace), dateOf: (i) => dayDate(trip, i) });

    for (const i of [3, 6]) {
      const day = days[i];
      expect(day.transfer).not.toBeNull();
      const types = day.items.map((it) => it.type);
      // Check out, travel, drop bags, then sightsee.
      expect(types.indexOf("checkout")).toBeLessThan(types.indexOf("travel"));
      expect(types.indexOf("travel")).toBeLessThan(types.indexOf("luggage"));
      const luggage = day.items.find((it) => it.type === "luggage")!;
      for (const visit of day.items.filter((it) => it.type === "visit")) expect(visit.start).toBeGreaterThanOrEqual(luggage.end);
      expect(day.tips.some((t) => t.id === "transfer")).toBe(true);
    }
    // Dinner never starts late at night.
    for (const day of days) {
      for (const item of day.items) if (item.type === "meal" && item.meal === "dinner" && !item.fixed) expect(item.start).toBeLessThanOrEqual(LATEST_DINNER);
    }
    // No researched dining exists for Italy: meals are placeholders, not invented restaurants.
    for (const day of days) for (const item of day.items) if (item.type === "meal") expect(item.suggestions).toEqual([]);
  });

  it("travel totals reconcile: day timelines add up to the trip total", async () => {
    const { profile, travel } = await setup();
    const repaired = repairProposedDays({ proposedDays: BEFORE, route: ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
    const { trip } = validateProposedItinerary({ proposedDays: repaired.days, route: ROUTE, profile, places, countryNames, travel });
    const legs = legsFor(trip);
    const days = buildTripTimeline({ trip, place: getPlace, legs, stays: resolveStays(trip, getPlace), dateOf: (i) => dayDate(trip, i) });
    const summary = summarizeTravel(legs.map((l) => l.route!));
    expect(days.reduce((sum, d) => sum + d.travelMin, 0)).toBe(summary.totalMin);
    expect(summary.onboardMin + summary.accessMin + summary.transferMin + summary.bufferMin).toBe(summary.totalMin);
    // Each timeline travel item shows the same door-to-door figure as its leg.
    for (const day of days) {
      for (const item of day.items) {
        if (item.type !== "travel") continue;
        expect(item.durationMin).toBe(legs.find((l) => l.leg.key === item.legKey)!.route!.durationMin);
      }
    }
  });

  it("the rationale comes from validated data and the summary can't claim feasibility it doesn't have", async () => {
    const { profile, travel } = await setup();
    const skeleton = planSkeleton(ROUTE, profile.request, places, travel);
    const repaired = repairProposedDays({ proposedDays: BEFORE, route: ROUTE, request: profile.request, instructions: "", exclusions: [], places, travel });
    const after = validateProposedItinerary({ proposedDays: repaired.days, route: ROUTE, profile, places, countryNames, travel });
    const rationale = buildRationale({ dayPlans: after.dayPlans, skeleton, issues: after.issues, profile, places, tradeOffs: [], changes: repaired.changes, startDate: INPUT.startDate });

    expect(rationale.overnight).toBe("3 nights in Rome, 3 nights in Florence, 2 nights in Venice.");
    expect(rationale.destinations.some((d) => /Day trip to Pisa from Florence/.test(d))).toBe(true);
    expect(rationale.route).toMatch(/Rome → Florence: High-speed train/);
    expect(rationale.unverified.join(" ")).toMatch(/estimates/);
    expect(rationale.requiresBooking?.some((b) => /Vatican Museums/.test(b))).toBe(true);
    expect(rationale.userProvided?.join(" ")).toMatch(/Arrival time not given/);

    const claim = "This itinerary is fully feasible and validated. Enjoy three cities by train.";
    const issues = [{ severity: "high" as const, code: "heavy-travel" as const, message: "Day 4 is long." }];
    const honest = sanitizeSummary(claim, "needs-attention", issues);
    expect(honest).toMatch(/^Needs attention: 1 issue/);
    expect(honest).not.toMatch(/feasible|validated/);
    expect(honest).toMatch(/Enjoy three cities/);
    expect(sanitizeSummary(claim, "ready", [])).toBe(claim);
  });
});
