import { describe, expect, it } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { rankBases } from "@/features/planning/bases";
import { planTrip } from "@/features/planning/engine";
import { dayTripFits } from "@/features/planning/feasibility";
import { interpretRequest } from "@/features/planning/interpret";
import { excursionClusters, overnightRegions, regionAsCluster } from "@/features/planning/relationships";
import { generateRoutes } from "@/features/planning/routes";
import { createTravelLookup, estimateTravel } from "@/features/planning/travel";

const names = Object.fromEntries(listCountries().map((country) => [country.code, country.name]));
const places = listPlaces();
const travel = createTravelLookup();

function swissRequest(days: number, pace: "balanced" | "packed" = "packed") {
  return interpretRequest(
    {
      countries: ["CH"],
      days,
      startDate: "2027-06-14",
      travelers: 2,
      mode: "transit",
      pace,
      interests: [],
      arrivalPlace: "zurich",
      walkingTolerance: "moderate",
      stayStyle: "few-bases",
    },
    places,
  );
}

describe("route-first itinerary planning", () => {
  it("builds geographic routes from overnight regions without repeating a base", () => {
    const request = swissRequest(8);
    const pool = places.filter((place) => place.countryCode === "CH" && !place.openData);
    const routes = generateRoutes(pool, request, travel);
    expect(routes.length).toBeGreaterThan(1);
    for (const route of routes) {
      expect(route.bases[0]?.slug).toBe("zurich");
      expect(new Set(route.bases.map((base) => base.slug)).size).toBe(route.bases.length);
    }
    const regions = overnightRegions(pool, travel, request);
    expect(regions.some((region) => region.bases.some((base) => base.slug === "lucerne"))).toBe(true);
    expect(regions.some((region) => region.bases.some((base) => ["interlaken", "lauterbrunnen", "grindelwald"].includes(base.slug)))).toBe(true);
    expect(regions.some((region) => region.bases.some((base) => base.slug === "zermatt"))).toBe(true);
  });

  it("chooses an overnight base that can actually reach the region's major excursion", () => {
    const request = swissRequest(8);
    const pool = places.filter((place) => place.countryCode === "CH" && !place.openData);
    const oberland = overnightRegions(pool, travel, request).find((region) => region.bases.some((base) => base.slug === "lauterbrunnen"));
    expect(oberland).toBeTruthy();
    const ranked = rankBases(regionAsCluster(oberland!), request, travel);
    const jungfrau = getPlace("jungfraujoch")!;
    expect(ranked.some((base) => dayTripFits(base, jungfrau, travel, request, 8))).toBe(true);
    expect(estimateTravel(ranked[0], jungfrau, "transit").durationMin).toBeLessThan(estimateTravel(getPlace("zurich")!, jungfrau, "transit").durationMin);
  });

  it("clusters excursions with their parent towns", () => {
    const request = swissRequest(8);
    const pool = places.filter((place) => place.countryCode === "CH" && !place.openData);
    const clusters = excursionClusters(pool, travel, request);
    const members = (slug: string) => clusters.find((cluster) => cluster.id === slug)?.members.map((place) => place.slug) ?? [];
    expect(members("grindelwald")).toContain("jungfraujoch");
    expect(members("lauterbrunnen")).toContain("staubbach-falls");
    expect(members("zermatt")).toContain("gornergrat");
    expect(members("lucerne")).toContain("chapel-bridge");
    expect(clusters.find((cluster) => cluster.id === "zermatt")?.major).toBe(true);
  });

  it("keeps a weather-sensitive mountain day swappable without claiming a forecast", () => {
    const plan = planTrip(
      {
        countries: ["CH"],
        days: 8,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "packed",
        interests: [],
        arrivalPlace: "zurich",
      },
      places,
      names,
    );
    const mountainDay = plan.plan.days.find((day) => day.stops.some((stop) => stop.slug === "jungfraujoch" || stop.slug === "gornergrat" || stop.slug === "mount-pilatus"));
    expect(mountainDay).toBeTruthy();
    expect(mountainDay!.note).toMatch(/planning recommendation, not a forecast/);
    expect(mountainDay!.note).not.toMatch(/timetable/);
    expect(plan.plan.days.every((day) => !/timetable/.test(day.note) || /not a timetable|estimate/.test(day.note))).toBe(true);
  });

  it("keeps an early departure within reach of the exit city", () => {
    const plan = planTrip(
      {
        countries: ["CH"],
        days: 6,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: [],
        arrivalPlace: "zurich",
        departurePlace: "zurich",
        arrivalTime: "18:30",
        departureTime: "08:10",
      },
      places,
      names,
    );
    const lastStay = getPlace(plan.trip.days.at(-2)!.stay!)!;
    expect(estimateTravel(lastStay, getPlace("zurich")!, "transit").durationMin).toBeLessThanOrEqual(150);
    expect(plan.trip.days[0].stops.length).toBeLessThanOrEqual(2);
    expect(plan.trip.days.at(-1)!.stops.length).toBeLessThanOrEqual(2);
  });

  it("can place Lucerne, the Bernese Oberland and Zermatt on an eight-day public-transport trip", () => {
    const plan = planTrip(
      {
        countries: ["CH"],
        days: 8,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "packed",
        interests: [],
        arrivalPlace: "zurich",
        walkingTolerance: "moderate",
        stayStyle: "few-bases",
      },
      places,
      names,
    );
    const stays = plan.plan.regions.map((region) => region.base.slug);
    const visited = plan.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug));
    expect(stays[0]).toBe("zurich");
    expect(stays).toContain("lucerne");
    expect(stays.some((slug) => ["interlaken", "lauterbrunnen", "grindelwald", "wengen", "murren"].includes(slug))).toBe(true);
    expect(stays).toContain("zermatt");
    expect(stays.indexOf("lucerne")).toBeLessThan(stays.findIndex((slug) => ["interlaken", "lauterbrunnen", "grindelwald"].includes(slug)));
    expect(visited).toContain("jungfraujoch");
    expect(visited).toContain("gornergrat");
    expect(plan.quality.backtracking).toBe(0);
    expect(plan.quality.rushedDays).toBe(0);
    expect(plan.quality.transportConfidence).toBe("estimate");
  });
});

describe("benchmark itineraries", () => {
  it("plans the Switzerland, Italy, Netherlands, Thailand, Maldives and multi-country cases", () => {
    const cases = [
      { countries: ["CH"], days: 8, startDate: "2027-06-14", pace: "packed" as const, arrivalPlace: "zurich" },
      { countries: ["CH"], days: 7, startDate: "2027-06-14", pace: "packed" as const, arrivalPlace: "zurich" },
      { countries: ["IT"], days: 7, startDate: "2027-05-10", pace: "balanced" as const },
      { countries: ["NL"], days: 4, startDate: "2027-04-12", pace: "balanced" as const },
      { countries: ["TH"], days: 10, startDate: "2027-01-10", pace: "balanced" as const, interests: ["beach", "landmark"] as const },
      { countries: ["MV"], days: 5, startDate: "2027-02-08", pace: "balanced" as const },
      { countries: ["CH", "IT", "FR"], days: 12, startDate: "2027-06-02", pace: "balanced" as const },
    ];
    for (const item of cases) {
      const plan = planTrip(
        {
          countries: item.countries,
          days: item.days,
          startDate: item.startDate,
          travelers: 2,
          mode: "transit",
          pace: item.pace,
          interests: item.countries[0] === "TH" ? ["beach", "landmark"] : [],
          arrivalPlace: "arrivalPlace" in item ? item.arrivalPlace : undefined,
        },
        places,
        names,
      );
      expect(plan.plan.days).toHaveLength(item.days);
      expect(plan.plan.days.every((day) => day.stops.length > 0)).toBe(true);
      expect(plan.quality.emptyDays).toBe(0);
      expect(plan.quality.transportConfidence).toBe("estimate");
    }
  }, 20000);
});
