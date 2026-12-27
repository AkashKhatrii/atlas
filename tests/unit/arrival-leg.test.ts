import { describe, expect, it, vi } from "vitest";
import { getPlace } from "@/features/destinations/catalog";
import { deriveLegs } from "@/features/itineraries/operations";
import { resolveStays } from "@/features/itineraries/stays";
import { buildDayTimeline } from "@/features/itineraries/timeline";
import { tripWith } from "./fixtures";

vi.mock("server-only", () => ({}));

describe("arrival leg", () => {
  it("starts the first day with the journey from the arrival city to the first stay", () => {
    const trip = tripWith([[], ["gornergrat"]], { arrivalSlug: "zurich", departureSlug: "zurich" });
    trip.days[0].stay = "zermatt";
    const stays = resolveStays(trip, getPlace);
    const arrival = deriveLegs(trip, stays).find((leg) => leg.kind === "from-arrival");
    expect(arrival).toMatchObject({ fromSlug: "zurich", toSlug: "zermatt", dayIndex: 0 });
  });

  it("starts the first day with the journey from the arrival city to the first stop", () => {
    const trip = tripWith([["chapel-bridge"]], { arrivalSlug: "zurich" });
    const arrival = deriveLegs(trip, resolveStays(trip, getPlace)).find((leg) => leg.kind === "from-arrival");
    expect(arrival).toMatchObject({ fromSlug: "zurich", toSlug: "chapel-bridge", dayIndex: 0, toStopId: trip.days[0].stops[0].id });
  });

  it("adds no arrival leg when the first stop is already the arrival city", () => {
    const trip = tripWith([["zurich"]], { arrivalSlug: "zurich" });
    expect(deriveLegs(trip, resolveStays(trip, getPlace)).some((leg) => leg.kind === "from-arrival")).toBe(false);
  });

  it("adds no arrival leg when no arrival city is set", () => {
    const trip = tripWith([[], ["lucerne"]]);
    trip.days[0].stay = "zermatt";
    expect(deriveLegs(trip, resolveStays(trip, getPlace)).some((leg) => leg.kind === "from-arrival")).toBe(false);
  });

  it("puts the arrival journey before check-in on a first day with no stops", () => {
    const trip = tripWith([[], ["lucerne"]], { arrivalSlug: "zurich" });
    trip.days[0].stay = "zermatt";
    const stays = resolveStays(trip, getPlace);
    const legs = deriveLegs(trip, stays).map((leg) => ({ leg, route: { durationMin: 180, distanceKm: 220, verification: "live" as const } }));
    const day = buildDayTimeline({
      trip,
      dayIndex: 0,
      place: (slug) => getPlace(slug),
      legs,
      stays,
      date: null,
    });
    const travelAt = day.items.findIndex((item) => item.type === "travel" && item.kind === "from-arrival");
    const checkinAt = day.items.findIndex((item) => item.type === "checkin");
    expect(travelAt).toBeGreaterThanOrEqual(0);
    expect(checkinAt).toBeGreaterThan(travelAt);
  });
});
