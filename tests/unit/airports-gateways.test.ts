import { describe, expect, it } from "vitest";
import { getPlace, listPlaces } from "@/features/destinations/catalog";
import { withRouteGateways } from "@/features/ai/planner/orchestrator";
import { gatewayFor } from "@/features/planning/gateways";
import { interpretRequest } from "@/features/planning/interpret";
import { isMajorExcursion, visitHours } from "@/features/planning/metadata";
import { strandedExcursions } from "@/features/planning/route-quality";
import { createTravelLookup } from "@/features/planning/travel";
import { airportFor } from "@/features/transport/airports";
import { estimateJourney } from "@/features/transport/estimate";
import { convert, formatMoney } from "@/lib/money";
import type { Place } from "@/types/domain";

const place = (slug: string) => getPlace(slug)!;
const vietnam = (overrides: Record<string, unknown> = {}) =>
  interpretRequest(
    { countries: ["VN"], days: 6, startDate: "2027-03-01", travelers: 2, mode: "transit", pace: "balanced", interests: [], walkingTolerance: "moderate", stayStyle: "few-bases", budget: "mid", bookingCount: 0, ...overrides } as never,
    listPlaces(),
  );

describe("airport access", () => {
  it("uses the airport a traveller would fly from, preferring larger airports unless much farther", () => {
    expect(airportFor(place("hoi-an"))?.airport.iata).toBe("DAD");
    // Điện Biên Phủ is closer to Sa Pa, but Hanoi is within twice the distance and far better connected.
    expect(airportFor(place("sa-pa"))?.airport.iata).toBe("HAN");
    // Cam Ranh is large but four times farther than Đà Lạt's own airport.
    expect(airportFor(place("da-lat"))?.airport.iata).toBe("DLI");
  });

  it("routes long hops through real airports, including the transfers at both ends", () => {
    const j = estimateJourney(place("ha-long"), place("hoi-an"), "transit");
    expect(j.mode).toBe("flight");
    expect(j.segments.map((s) => s.label).join(" ")).toMatch(/HPH → DAD/);
    expect(j.accessMin).toBeGreaterThan(60);
    expect(j.totalMin).toBeGreaterThan(240);
  });

  it("flies to an island with its own airport instead of a day-long ferry", () => {
    const j = estimateJourney(place("bangkok"), place("ko-samui"), "transit");
    expect(j.mode).toBe("flight");
    expect(j.totalMin).toBeLessThan(300);
  });
});

describe("arrival and departure gateways", () => {
  it("ends at the town next to the last base's airport", () => {
    const g = gatewayFor(place("hoi-an"), listPlaces());
    expect(g?.airport.iata).toBe("DAD");
    expect(g?.place.slug).toBe("da-nang");
  });

  it("keeps the pre-route arrival and departure when both cities were already chosen", () => {
    const chosen = vietnam();
    expect(chosen.arrival?.slug).toBe("hanoi");
    expect(chosen.departure?.slug).toBe("hanoi");
    expect(withRouteGateways(chosen, [place("hanoi"), place("ha-long"), place("hoi-an")], listPlaces())).toBe(chosen);
  });

  it("keeps cities the traveller gave", () => {
    const given = vietnam({ arrivalPlace: "ho-chi-minh-city", departurePlace: "hanoi" });
    expect(withRouteGateways(given, [place("hoi-an")], listPlaces())).toBe(given);
  });
});

describe("overnight experiences and one-night bases", () => {
  it("splits an overnight cruise across two days instead of treating it as a full-day excursion", () => {
    const bay = place("ha-long-bay");
    expect(visitHours(bay)).toBe(3);
    expect(isMajorExcursion(bay)).toBe(false);
  });

  it("flags a one-night base between long journeys whose headline is a full-day excursion", () => {
    const request = { ...vietnam(), arrival: place("hanoi"), departure: place("da-nang") };
    const travel = createTravelLookup();
    const dayTrip = { ...place("ha-long-bay"), overnightExperience: undefined } as Place;
    const catalog = listPlaces().map((p) => (p.slug === dayTrip.slug ? dayTrip : p));
    const bases = ["hanoi", "hanoi", "ha-long", "hoi-an", "hoi-an"].map(place);
    const issues = strandedExcursions(bases, request, travel, catalog);
    expect(issues.map((i) => i.slug)).toEqual(["ha-long-bay"]);
    // As an overnight cruise it fits the one night.
    expect(strandedExcursions(bases, request, travel, listPlaces())).toEqual([]);
  });
});

describe("INR", () => {
  it("converts and formats rupees with Indian digit grouping", () => {
    expect(formatMoney(150000, "INR")).toBe("₹1,50,000");
    expect(Math.round(convert(100, "CHF", "INR"))).toBeGreaterThan(10000);
  });
});
