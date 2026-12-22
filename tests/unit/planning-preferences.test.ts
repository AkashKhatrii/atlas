import { describe, expect, it } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { planTrip } from "@/features/planning/engine";
import { scheduleDay } from "@/features/planning/schedule";
import { interpretRequest } from "@/features/planning/interpret";
import { createTravelLookup } from "@/features/planning/travel";
import { destinationSignificance, experienceRole } from "@/features/planning/significance";

const names = Object.fromEntries(listCountries().map((country) => [country.code, country.name]));
const places = listPlaces();

const swiss = {
  countries: ["CH"],
  days: 8,
  startDate: "2027-06-14",
  travelers: 2,
  mode: "transit" as const,
  pace: "packed" as const,
  interests: [] as [],
  arrivalPlace: "zurich",
  walkingTolerance: "moderate" as const,
  stayStyle: "few-bases" as const,
};

function museumsOn(day: { stops: { slug: string }[] }) {
  return day.stops.filter((stop) => getPlace(stop.slug)?.category === "museum").length;
}

describe("preference handling and destination significance", () => {
  it("keeps Grindelwald in the catalogue as a significant village destination", () => {
    const grindelwald = getPlace("grindelwald")!;
    expect(grindelwald.kind).toBe("destination");
    expect(grindelwald.settlementType).toBe("village");
    expect(grindelwald.editorialPriority).toBe(1);
    expect(destinationSignificance(grindelwald)).toBeGreaterThan(destinationSignificance(getPlace("staubbach-falls")!));
    expect(places.some((place) => /grindelwald-first|first-bahn/i.test(place.slug))).toBe(false);
  });

  it("treats the Matterhorn as a landmark rather than a separate sightseeing stop", () => {
    expect(experienceRole(getPlace("matterhorn")!)).toBe("landmark");
    expect(experienceRole(getPlace("gornergrat")!)).toBe("excursion");
  });

  it("does not put two museums on a default Switzerland day and still considers Grindelwald", () => {
    const plan = planTrip(swiss, places, names);
    const visited = plan.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug));
    expect(plan.plan.days.every((day) => museumsOn(day) <= 1)).toBe(true);
    expect(plan.plan.diagnostic?.considered.some((item) => item.slug === "grindelwald")).toBe(true);
    expect(visited.some((s) => ["grindelwald", "wengen", "murren", "lauterbrunnen"].includes(s))).toBe(true);
    expect(visited).toContain("jungfraujoch");
    expect(visited).toContain("gornergrat");
    expect(visited).not.toContain("matterhorn");
    expect(plan.plan.diagnostic?.overlaps).toEqual([]);
    const pilatusDay = plan.plan.days.find((day) => day.stops.some((stop) => stop.slug === "mount-pilatus"));
    expect(pilatusDay?.base.slug).toBe("lucerne");
    const bases = plan.plan.regions.map((region) => region.base.slug);
    expect([bases[0], bases[1], bases[3]]).toEqual(["zurich", "lucerne", "zermatt"]);
    expect(["interlaken", "lauterbrunnen"]).toContain(bases[2]);
    expect(plan.plan.days.at(-1)!.stops.length).toBeGreaterThan(0);
    expect(plan.plan.days.every((day) => day.stops.length > 0)).toBe(true);
  });

  it("changes the itinerary when mountain or museum interests are selected", () => {
    const open = planTrip(swiss, places, names);
    const mountains = planTrip({ ...swiss, interests: ["mountain", "nature"] }, places, names);
    const museums = planTrip({ ...swiss, pace: "balanced", interests: ["museum"] }, places, names);
    const museumCount = (plan: typeof open) => plan.plan.days.flatMap((day) => day.stops).filter((stop) => stop.category === "museum").length;
    const mountainCount = (plan: typeof open) =>
      plan.plan.days.flatMap((day) => day.stops).filter((stop) => stop.category === "mountain" || stop.category === "nature" || stop.category === "viewpoint").length;
    expect(museumCount(museums)).toBeGreaterThan(museumCount(open));
    expect(mountainCount(mountains)).toBeGreaterThan(mountainCount(open));
    expect(museumCount(museums)).toBeGreaterThan(0);
    const signature = (plan: typeof open) => plan.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug)).join(",");
    expect(signature(mountains)).not.toBe(signature(open));
    expect(signature(museums)).not.toBe(signature(open));
    // Zurich's museums close on Mondays, the arrival day here, so the default plan may have none.
    // Every museum that is planned must still be open on its day (see opening-hours tests).
    expect(planTrip(swiss, places, names).plan.diagnostic?.omittedMajor.find((item) => item.slug === "matterhorn")?.reason).toBe("overlapping landmark experience");
  });

  it("keeps Jungfrau-region days feasible and the last day practical", () => {
    const plan = planTrip(swiss, places, names);
    const request = interpretRequest(swiss, places);
    const travel = createTravelLookup();
    for (const day of plan.plan.days) {
      const scheduled = scheduleDay(day.stops, day.base, day.stay, request, travel, day.dayIndex, 0);
      expect(scheduled.feasible || day.dayIndex === 0 || day.dayIndex === plan.plan.days.length - 1).toBe(true);
      const villages = day.stops.filter((stop) => stop.kind === "destination" && stop.settlementType === "village");
      expect(villages.length).toBeLessThanOrEqual(1);
    }
    expect(plan.plan.days.at(-1)!.note).toMatch(/practical|departure/i);
    const oberlandDays = plan.plan.days.filter((day) => ["lauterbrunnen", "grindelwald", "interlaken", "wengen", "murren"].includes(day.base.slug));
    for (const day of oberlandDays) {
      const villages = day.stops.filter((stop) => stop.kind === "destination" && stop.settlementType === "village").map((stop) => stop.slug);
      const foreign = day.stops.filter((stop) => stop.parentSlug && villages.length === 1 && stop.parentSlug !== villages[0] && stop.parentSlug !== day.base.slug);
      expect(foreign).toEqual([]);
    }
  });

  it("responds to interests on Italy, the Netherlands, and Thailand", () => {
    const italy = planTrip({ countries: ["IT"], days: 7, startDate: "2027-05-10", travelers: 2, mode: "transit", pace: "balanced", interests: [] }, places, names);
    expect(italy.plan.days.every((day) => day.stops.length > 0)).toBe(true);
    expect(italy.plan.days.every((day) => museumsOn(day) <= 1)).toBe(true);

    const dutchDefault = planTrip({ countries: ["NL"], days: 4, startDate: "2027-04-12", travelers: 2, mode: "transit", pace: "balanced", interests: [] }, places, names);
    const dutchMuseums = planTrip({ countries: ["NL"], days: 4, startDate: "2027-04-12", travelers: 2, mode: "transit", pace: "balanced", interests: ["museum"] }, places, names);
    const count = (plan: typeof dutchDefault) => plan.plan.days.flatMap((day) => day.stops).filter((stop) => stop.category === "museum").length;
    expect(count(dutchMuseums)).toBeGreaterThanOrEqual(count(dutchDefault));
    expect(dutchMuseums.plan.days.some((day) => museumsOn(day) >= 1)).toBe(true);

    const thailand = planTrip({ countries: ["TH"], days: 10, startDate: "2027-01-10", travelers: 2, mode: "transit", pace: "balanced", interests: ["beach"] }, places, names);
    expect(thailand.plan.days.flatMap((day) => day.stops).some((stop) => stop.category === "beach")).toBe(true);
  });
});
