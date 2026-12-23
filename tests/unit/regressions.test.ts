import { describe, expect, it } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { dayDate, deriveLegs } from "@/features/itineraries/operations";
import { resolveStays } from "@/features/itineraries/stays";
import { buildDayTimeline, buildTripTimeline, LATEST_DINNER, mealSuggestions, parseInstructions, type TimelineLeg } from "@/features/itineraries/timeline";
import type { Trip } from "@/features/itineraries/types";
import { scoreWithIssues, validationStatus, type PlanIssue } from "@/features/planning/assessment";
import { planTrip } from "@/features/planning/engine";
import { findExperienceIssues, relationBetween, requestedRepeats } from "@/features/planning/experiences";
import { estimateTravel } from "@/features/planning/travel";
import type { TripRequest } from "@/features/planning/types";
import { summarizeTravel } from "@/features/transport/totals";
import { tripSchema } from "@/lib/validation/trip";
import { tripWith } from "./fixtures";

const places = listPlaces();
const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const place = (slug: string) => getPlace(slug)!;

const base: TripRequest = { countries: ["CH"], days: 8, startDate: "2027-06-14", travelers: 2, mode: "transit", pace: "balanced", interests: [] };

function estimatedLegs(trip: Trip): TimelineLeg[] {
  return deriveLegs(trip, resolveStays(trip, getPlace)).map((leg) => {
    const e = estimateTravel(place(leg.fromSlug), place(leg.toSlug), leg.mode);
    return { leg, route: { durationMin: e.durationMin, distanceKm: e.distanceKm, verification: "demo" as const, journey: e.journey, basis: "estimated" as const } };
  });
}

function timelines(trip: Trip) {
  const legs = estimatedLegs(trip);
  return { legs, days: buildTripTimeline({ trip, place: getPlace, legs, stays: resolveStays(trip, getPlace), dateOf: (i) => dayDate(trip, i) }) };
}

/** Invariants every generated plan must meet, whatever the destination. */
function expectSound(result: ReturnType<typeof planTrip>) {
  const { trip, quality } = result;
  expect(tripSchema.safeParse(trip).success).toBe(true);
  const attractions = trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug)).filter((s) => place(s).kind === "attraction");
  expect(new Set(attractions).size).toBe(attractions.length);
  expect(attractions.filter((s) => place(s).partOf && attractions.includes(place(s).partOf!))).toEqual([]);
  // A critical problem can never be presented as ready.
  if (quality.issues.some((i) => i.severity === "critical")) {
    expect(quality.status).toBe("needs-attention");
    expect(quality.score).toBeLessThanOrEqual(59);
  }
  expect(trip.validation?.status).toBe(quality.status);
  const { legs, days } = timelines(trip);
  expect(days.reduce((s, d) => s + d.travelMin, 0)).toBe(summarizeTravel(legs.map((l) => l.route!)).totalMin);
  for (const day of days) {
    for (const item of day.items) {
      if (item.type === "meal" && item.meal === "dinner" && !item.fixed) expect(item.start).toBeLessThanOrEqual(LATEST_DINNER);
    }
  }
  return days;
}

describe("regression: Switzerland", () => {
  it("8 days: sound plan, Swiss rail journeys at rail speeds", () => {
    const result = planTrip(base, places, names);
    expectSound(result);
    const zl = estimateTravel(place("zurich"), place("lucerne"), "transit");
    expect(zl.durationMin).toBeLessThanOrEqual(90);
    expect(zl.journey?.mode).toMatch(/rail/);
  });

  it("Jungfraujoch is never scheduled on a day that changes base", () => {
    const result = planTrip(base, places, names);
    const stays = result.trip.days.map((d) => d.stay);
    result.trip.days.forEach((day, i) => {
      if (i > 0 && stays[i] && stays[i - 1] !== stays[i]) expect(day.stops.map((s) => s.placeSlug)).not.toContain("jungfraujoch");
    });
  });
});

describe("regression: Dubai", () => {
  const dubai: TripRequest = { ...base, countries: ["AE"], days: 6, startDate: "2027-02-10", exclusions: ["religious"], interests: ["landmark", "beach"] };

  it("6 days with an exclusion: sound plan, nothing excluded", () => {
    const result = planTrip(dubai, places, names);
    expectSound(result);
    expect(result.trip.days.flatMap((d) => d.stops).every((s) => !place(s.placeSlug).religious)).toBe(true);
  });

  it("dining areas are only suggested near the day's own places", () => {
    expect(mealSuggestions(["AE"], 0, "dinner", ["burj-khalifa"]).map((m) => m.name)).toEqual(["Downtown Dubai"]);
    expect(mealSuggestions(["AE"], 0, "dinner", ["sheikh-zayed-grand-mosque", "abu-dhabi"])).toEqual([]);
    expect(mealSuggestions(["IT"], 0, "lunch", ["colosseum", "rome"])).toEqual([]);
  });
});

describe("regression: other trip shapes", () => {
  it("saves AI-extracted preferences longer than a short tag", () => {
    const { trip } = planTrip({ ...base, countries: ["IT"], days: 5 }, places, names);
    const long = "First time in Italy: cozy, classic itinerary like the famous ones seen in reels";
    const saved = { ...trip, preferences: { interests: [], exclusions: ["crowded tourist traps at peak hours"], preferences: [long, long.slice(0, 60)] } };
    expect(tripSchema.safeParse(saved).success).toBe(true);
  });

  it("4 days in one city: no base changes, no repeats", () => {
    const result = planTrip({ ...base, countries: ["IT"], days: 4, arrivalPlace: "rome", departurePlace: "rome", stayStyle: "one-base" }, places, names);
    expectSound(result);
    const stays = result.trip.days.slice(0, -1).map((d) => d.stay);
    expect(new Set(stays).size).toBe(1);
  });

  it("multi-country: cross-border rail is rail, not road", () => {
    const result = planTrip({ ...base, countries: ["CH", "IT"], days: 10 }, places, names);
    expectSound(result);
    const j = estimateTravel(place("zurich"), place("milan"), "transit").journey!;
    expect(["high-speed-rail", "regional-rail"]).toContain(j.mode);
    expect(j.distanceKm / (j.onboardMin / 60)).toBeGreaterThan(60);
  });

  it("late arrival keeps the first day light; early departure keeps the last day light", () => {
    const result = planTrip({ ...base, arrivalTime: "21:00", departureTime: "09:00" }, places, names);
    expectSound(result);
    const [first, last] = [result.plan.days[0], result.plan.days.at(-1)!];
    expect(first.visitHours).toBeLessThanOrEqual(2);
    expect(last.visitHours).toBeLessThanOrEqual(2);
  });

  it("no start date: weekly closures can't be checked, so the plan is not 'ready'", () => {
    const result = planTrip({ ...base, startDate: null }, places, names);
    expectSound(result);
    expect(["incomplete", "needs-attention"]).toContain(result.quality.status);
  });
});

describe("experience relationships", () => {
  it("knows nested, combined and complex attractions without treating shared sites as duplicates", () => {
    expect(relationBetween(place("sistine-chapel"), place("vatican-museums"))).toBe("nested");
    expect(relationBetween(place("colosseum"), place("roman-forum"))).toBe("combined");
    expect(relationBetween(place("leaning-tower-of-pisa"), place("piazza-dei-miracoli"))).toBe("complex");
    expect(relationBetween(place("doges-palace"), place("st-marks-basilica"))).toBe("complex");
    expect(relationBetween(place("bridge-of-sighs"), place("doges-palace"))).toBe("nested");
    expect(relationBetween(place("uffizi"), place("galleria-dell-accademia"))).toBeNull();
    expect(place("florence-cathedral").components?.some((c) => /Dome/.test(c.name) && c.entry === "separate")).toBe(true);
  });

  it("flags repeats unless the traveller asked for them", () => {
    const days = [
      { dayIndex: 0, stops: [place("colosseum")] },
      { dayIndex: 1, stops: [place("colosseum")] },
    ];
    expect(findExperienceIssues(days).map((i) => i.code)).toContain("repeated-attraction");
    const allow = requestedRepeats("We'd love to see the Colosseum again at night.", places);
    expect(findExperienceIssues(days, { allowRepeats: allow }).map((i) => i.code)).not.toContain("repeated-attraction");
  });
});

describe("assessment", () => {
  const issue = (severity: PlanIssue["severity"]): PlanIssue => ({ severity, code: "rushed-day", message: "x" });

  it("caps the score by the most severe open issue", () => {
    expect(scoreWithIssues(100, [issue("critical")])).toBeLessThanOrEqual(59);
    expect(scoreWithIssues(100, [issue("high")])).toBeLessThanOrEqual(84);
    expect(scoreWithIssues(100, [issue("medium")])).toBeLessThanOrEqual(94);
    expect(scoreWithIssues(100, [issue("low")])).toBe(99);
  });

  it("derives the status from severities and information gaps", () => {
    expect(validationStatus([issue("critical")])).toBe("needs-attention");
    expect(validationStatus([issue("high")])).toBe("needs-attention");
    expect(validationStatus([issue("medium")])).toBe("ready-with-warnings");
    expect(validationStatus([issue("low")])).toBe("ready");
    expect(validationStatus([], { undated: true, stops: 4, unknownHours: 0 })).toBe("incomplete");
    expect(validationStatus([], { undated: false, stops: 4, unknownHours: 3 })).toBe("incomplete");
  });
});

describe("day timeline rules", () => {
  const legsOf = (trip: Trip) => estimatedLegs(trip);

  it("a visit that can't fit its hours is listed without a time instead of shifting the day", () => {
    // Vatican Museums close at 14:00 on Sundays; after a long morning there's no room.
    const trip = tripWith([["st-peters-basilica", "castel-sant-angelo", "vatican-museums"]], { startDate: "2027-05-16" });
    const day = buildDayTimeline({ trip, dayIndex: 0, place: getPlace, legs: legsOf(trip), stays: [], date: "2027-05-16" });
    const vatican = day.items.find((i) => i.type === "visit" && i.stop.placeSlug === "vatican-museums");
    expect(vatican?.type === "visit" && vatican.unscheduled).toBe(true);
    expect(day.conflicts.some((c) => c.id.startsWith("hours-"))).toBe(true);
  });

  it("unknown hours are provisional, and a town visit is a flexible block", () => {
    const trip = tripWith([["florence", "ponte-vecchio", "uffizi"]]);
    const day = buildDayTimeline({ trip, dayIndex: 0, place: getPlace, legs: legsOf(trip), stays: [], date: "2027-06-15" });
    const visit = (slug: string) => day.items.find((i) => i.type === "visit" && i.stop.placeSlug === slug)!;
    const town = visit("florence");
    expect(town.type === "visit" && town.flexible).toBeTruthy();
    expect(town.type === "visit" && town.durationMin).toBeLessThanOrEqual(90);
    expect(visit("ponte-vecchio").type === "visit" && (visit("ponte-vecchio") as { hoursStatus: string }).hoursStatus).toBe("provisional");
    expect((visit("uffizi") as { hoursStatus: string }).hoursStatus).toBe("verified");
  });

  it("departure day: long visits are conditional without a departure time; a stated flight time is respected", () => {
    const trip = tripWith([["rome"], ["vatican-museums"]]);
    const stays = resolveStays(trip, getPlace);
    const noTime = buildDayTimeline({ trip, dayIndex: 1, place: getPlace, legs: legsOf(trip), stays, date: "2027-06-15" });
    const v = noTime.items.find((i) => i.type === "visit")!;
    expect(v.type === "visit" && v.conditional).toBe(true);

    expect(parseInstructions(["Our flight is at 15:30"]).departure).toEqual({ at: 15 * 60 + 30, by: "flight" });
    const flying = { ...trip, days: trip.days.map((d, i) => (i === 1 ? { ...d, instructions: "Flight at 13:00" } : d)) };
    const withTime = buildDayTimeline({ trip: flying, dayIndex: 1, place: getPlace, legs: legsOf(flying), stays, date: "2027-06-15" });
    expect(withTime.conflicts.some((c) => c.id.startsWith("leave-"))).toBe(true);
  });

  it("a late evening transfer gets no midnight dinner", () => {
    const trip = tripWith([["florence"], ["venice", "burano", "murano"]]);
    const stays = resolveStays(trip, getPlace);
    const legs = legsOf(trip).map((l) => (l.leg.kind === "to-stay" && l.leg.dayIndex === 1 ? { ...l, route: { ...l.route!, durationMin: 400 } } : l));
    const late = { ...trip, days: trip.days.map((d, i) => (i === 1 ? { ...d, stay: "rome" } : d)) };
    const day = buildDayTimeline({ trip: late, dayIndex: 1, place: getPlace, legs, stays: resolveStays(late, getPlace), date: "2027-06-15" });
    for (const item of day.items) if (item.type === "meal" && item.meal === "dinner") expect(item.start).toBeLessThanOrEqual(LATEST_DINNER);
    expect(stays).toBeDefined();
  });
});
