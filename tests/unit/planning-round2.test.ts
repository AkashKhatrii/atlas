import { describe, expect, it } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { metadataCoverage } from "@/features/planning/metadata";
import { planTrip } from "@/features/planning/engine";
import type { TripRequest } from "@/features/planning/types";

const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const places = listPlaces();

function plan(request: TripRequest) {
  return planTrip(request, places, names);
}

function stays(trip: { days: { stay?: string }[] }) {
  return [...new Set(trip.days.flatMap((day) => (day.stay ? [day.stay] : [])))];
}

const base = { travelers: 2, mode: "transit" as const, pace: "balanced" as const, interests: [] as TripRequest["interests"] };

describe("second-round itinerary cases", () => {
  it("plans Switzerland, Italy, Thailand, the Netherlands, the Maldives, and a multi-country trip", () => {
    const swiss = plan({ ...base, countries: ["CH"], days: 7, startDate: "2027-06-14" });
    expect(swiss.trip.days).toHaveLength(7);
    expect(swiss.plan.days.every((day) => day.stops.length > 0)).toBe(true);
    expect(swiss.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug))).toContain("jungfraujoch");

    const italy = plan({ ...base, countries: ["IT"], days: 7, startDate: "2027-05-10" });
    expect(stays(italy.trip).length).toBeGreaterThanOrEqual(2);
    expect(italy.plan.quality.backtracking).toBe(0);

    const thailand = plan({ ...base, countries: ["TH"], days: 10, startDate: "2027-01-10", interests: ["beach"] });
    expect(stays(thailand.trip).some((slug) => getPlace(slug)?.category === "beach")).toBe(true);
    expect(thailand.plan.days.every((day) => day.travelMin <= 360)).toBe(true);

    const netherlands = plan({ ...base, countries: ["NL"], days: 4, startDate: "2027-04-12" });
    expect(stays(netherlands.trip)).toEqual(["amsterdam"]);
    expect(netherlands.trip.days.flatMap((day) => day.stops.map((stop) => stop.placeSlug)).some((slug) => ["haarlem", "zaanse-schans", "keukenhof"].includes(slug))).toBe(true);

    const maldives = plan({ ...base, countries: ["MV"], days: 5, startDate: "2027-02-08" });
    const maldivesStays = maldives.trip.days.flatMap((day) => (day.stay ? [day.stay] : []));
    const maldivesStayRegions = new Set(maldivesStays.map((slug) => getPlace(slug)?.region).filter(Boolean));
    expect(maldivesStayRegions.size).toBeLessThanOrEqual(2);
    expect(maldivesStays).toContain("male");
    expect(maldivesStays.at(-1)).toBe("male");
    expect(maldives.trip.days.at(-2)?.stay).toBe("male");
    expect(maldives.warnings.join(" ")).toMatch(/ferry|boat|estimate|unverified/i);
    expect(maldives.trip.days.every((day) => day.stops.length > 0)).toBe(true);

    const europe = plan({ ...base, countries: ["CH", "IT", "FR"], days: 12, startDate: "2027-06-02" });
    const countries = new Set(europe.trip.days.flatMap((day) => day.stops.map((stop) => getPlace(stop.placeSlug)!.countryCode)));
    expect(countries.size).toBeGreaterThanOrEqual(2);
    expect(europe.plan.days.every((day) => day.stops.length > 0)).toBe(true);
  }, 20000);

  it("keeps arrival, departure, winter, and low-walking plans feasible", () => {
    const constrained = plan({
      ...base,
      countries: ["CH"],
      days: 6,
      startDate: "2027-06-14",
      arrivalPlace: "zurich",
      departurePlace: "zurich",
      arrivalTime: "18:30",
      departureTime: "08:10",
    });
    expect(constrained.trip.days[0].stops.length).toBeLessThanOrEqual(2);
    expect(constrained.plan.days.at(-1)!.base.slug).toBe("zurich");
    expect(constrained.trip.days.at(-1)!.stops).toHaveLength(0);

    const winter = plan({ ...base, countries: ["CH"], days: 6, startDate: "2027-01-12", interests: ["mountain"] });
    expect(winter.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug))).not.toContain("mount-pilatus");

    const easy = plan({ ...base, countries: ["CH"], days: 6, startDate: "2027-06-14", walkingTolerance: "low" });
    expect(easy.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug))).not.toContain("jungfraujoch");
  });

  it("leaves missing planning metadata unknown", () => {
    const coverage = metadataCoverage(places);
    expect(coverage.durationKnown).toBe(coverage.places);
    expect(coverage.seasonKnown).toBe(coverage.places);
    expect(coverage.hoursKnown).toBe(places.filter((place) => place.openingHours).length);
    expect(coverage.walkingKnown).toBe(0);
    expect(coverage.overnightKnown).toBe(0);
  });
});
