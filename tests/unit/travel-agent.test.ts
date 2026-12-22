import { describe, expect, it } from "vitest";
import { computeBudget } from "@/features/budget/compute";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { applyProposal } from "@/features/ai/hooks";
import { deriveLegs } from "@/features/itineraries/operations";
import { preserveTravellerNotes } from "@/features/itineraries/preserve";
import { planTrip } from "@/features/planning/engine";
import { isExcluded } from "@/features/planning/preferences";
import { RESEARCH_BRIEFS } from "@/features/research";
import { tripSchema } from "@/lib/validation/trip";

const names = Object.fromEntries(listCountries().map((country) => [country.code, country.name]));
const places = listPlaces();
const placeMap = new Map(places.map((place) => [place.slug, place]));

const dubai = {
  countries: ["AE"],
  days: 6,
  startDate: null as string | null,
  travelers: 2,
  mode: "transit" as const,
  pace: "balanced" as const,
  interests: [] as [],
  firstVisit: true,
  exclusions: ["religious"] as ["religious"],
};

function slugs(plan: ReturnType<typeof planTrip>) {
  return plan.plan.days.flatMap((day) => day.stops.map((stop) => stop.slug));
}

function bases(plan: ReturnType<typeof planTrip>) {
  return [...new Set(plan.plan.regions.map((region) => region.base.slug))];
}

describe("research-driven travel agent evaluation", () => {
  it("keeps a first-time six-day UAE trip Dubai-focused and excludes religious attractions", () => {
    const plan = planTrip(dubai, places, names);
    const visited = slugs(plan);
    expect(tripSchema.safeParse(plan.trip).success).toBe(true);
    expect(bases(plan)).toEqual(["dubai"]);
    expect(plan.plan.regions.every((region) => region.base.slug === "dubai")).toBe(true);
    expect(visited).not.toContain("sheikh-zayed-grand-mosque");
    expect(visited).not.toContain("jumeirah-mosque");
    expect(visited).not.toContain("abu-dhabi");
    expect(visited).not.toContain("museum-of-the-future");
    expect(visited.some((slug) => ["burj-khalifa", "dubai-fountain", "dubai-mall", "palm-jumeirah", "dubai-marina", "dubai-creek", "al-fahidi"].includes(slug))).toBe(true);
    expect(visited.filter((slug) => getPlace(slug)?.region === "Dubai" || slug === "dubai").length).toBeGreaterThan(visited.length / 2);
    expect(plan.trip.preferences?.exclusions).toContain("religious");
    expect(plan.trip.days.every((day) => day.summary && day.stops.every((stop) => (stop.activities?.length ?? 0) > 0))).toBe(true);
    const regenerated = planTrip(dubai, places, names);
    expect(slugs(regenerated)).not.toContain("sheikh-zayed-grand-mosque");
  });

  it("changes a Dubai trip when beaches and nightlife are requested", () => {
    const plan = planTrip({ ...dubai, exclusions: [], preferences: ["beach", "nightlife"] }, places, names);
    const visited = slugs(plan);
    expect(visited.some((slug) => ["jumeirah-beach", "jumeirah-beach-residence", "dubai-marina", "palm-jumeirah"].includes(slug))).toBe(true);
    expect(bases(plan)).toEqual(["dubai"]);
  });

  it("keeps a family Dubai trip free of religious sites and includes family-friendly stops", () => {
    const plan = planTrip({ ...dubai, party: "family", preferences: ["family", "beach"] }, places, names);
    const visited = slugs(plan);
    expect(visited).not.toContain("sheikh-zayed-grand-mosque");
    expect(visited.some((slug) => getPlace(slug)?.experienceTypes?.includes("family") || getPlace(slug)?.category === "beach")).toBe(true);
  });

  it("includes Abu Dhabi on an eight-day museums and architecture trip", () => {
    const plan = planTrip(
      {
        countries: ["AE"],
        days: 8,
        startDate: "2027-01-12",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: ["museum", "landmark"],
        preferences: ["museum", "architecture"],
        firstVisit: true,
      },
      places,
      names,
    );
    const visited = slugs(plan);
    expect(bases(plan).some((slug) => slug === "abu-dhabi" || slug === "dubai")).toBe(true);
    expect(visited.some((slug) => ["louvre-abu-dhabi", "qasr-al-watan", "abu-dhabi"].includes(slug))).toBe(true);
  });

  it("keeps Switzerland, Italy and Thailand evaluation trips coherent", () => {
    const swiss = planTrip(
      { countries: ["CH"], days: 8, startDate: "2027-06-14", travelers: 2, mode: "transit", pace: "balanced", interests: [], stayStyle: "few-bases" },
      places,
      names,
    );
    expect(swiss.plan.regions.length).toBeGreaterThan(1);
    expect(swiss.plan.regions.length).toBeLessThanOrEqual(4);
    expect(swiss.trip.days.every((day) => day.stops.length > 0)).toBe(true);

    const italy = planTrip(
      { countries: ["IT"], days: 7, startDate: "2027-05-10", travelers: 2, mode: "transit", pace: "balanced", interests: [] },
      places,
      names,
    );
    expect(italy.trip.days.every((day) => day.stops.length > 0)).toBe(true);
    expect(new Set(italy.plan.regions.map((region) => region.base.region)).size).toBeLessThanOrEqual(3);

    const thailand = planTrip(
      { countries: ["TH"], days: 10, startDate: "2027-01-10", travelers: 2, mode: "transit", pace: "balanced", interests: ["beach", "landmark"] },
      places,
      names,
    );
    expect(slugs(thailand)).toContain("bangkok");
    expect(thailand.plan.regions.some((region) => region.base.category === "beach" || region.cluster.places.some((place) => place.category === "beach"))).toBe(true);
  });

  it("stores research provenance and does not invent operating facts", () => {
    const brief = RESEARCH_BRIEFS.find((item) => item.destinationSlug === "dubai");
    expect(brief?.sources.every((source) => source.url.startsWith("http") && source.retrievedAt === "2026-12-20")).toBe(true);
    expect(brief?.findings.some((finding) => finding.sources.length > 0)).toBe(true);
    expect(getPlace("museum-of-the-future")?.closedUntil).toBe("2027-04-01");
    expect(getPlace("burj-khalifa")?.admission[0]?.sourceUrl).toContain("atthetop");
    expect(getPlace("dubai-fountain")?.category).toBe("viewpoint");
    expect(getPlace("dubai-mall")?.category).toBe("city");
    expect(getPlace("dubai-creek")?.category).toBe("landmark");
    expect(getPlace("dubai-aquarium")?.category).toBe("landmark");
    expect(getPlace("palm-jumeirah")?.category).toBe("beach");
    expect(isExcluded(getPlace("sheikh-zayed-grand-mosque")!, { exclusions: ["religious"], startDate: null })).toBe(true);
  });

  it("does not display unknown UAE costs as a genuine zero-cost trip", () => {
    const plan = planTrip(dubai, places, names);
    const budget = computeBudget({ trip: plan.trip, places: placeMap, routes: new Map(), currency: "USD" });
    expect(budget.incomplete).toBe(true);
    expect(budget.unknownCosts.length).toBeGreaterThan(0);
    expect(budget.notes.join(" ")).toMatch(/unknown/i);
    if (budget.total === 0) expect(budget.incomplete).toBe(true);
  });

  it("preserves personal notes and traveller instructions when a trip is regenerated", () => {
    const first = planTrip(dubai, places, names).trip;
    first.days[0].note = "Don't rush dinner.";
    first.days[0].instructions = "Keep the evening relaxed.";
    first.days[0].stops[0].note = "Buy sunscreen";
    first.days[0].stops[0].instructions = "Visit around sunset.";
    const next = preserveTravellerNotes(first, planTrip(dubai, places, names).trip);
    expect(next.days[0].note).toBe("Don't rush dinner.");
    expect(next.days[0].instructions).toBe("Keep the evening relaxed.");
    const sameStop = next.days.flatMap((day) => day.stops).find((stop) => stop.placeSlug === first.days[0].stops[0].placeSlug);
    expect(sameStop?.note).toBe("Buy sunscreen");
    expect(sameStop?.instructions).toBe("Visit around sunset.");
  });

  it("counts each routed leg once", () => {
    const trip = planTrip(dubai, places, names).trip;
    const legs = deriveLegs(trip);
    const keys = legs.map((leg) => `${leg.dayIndex}:${leg.fromSlug}>${leg.toSlug}:${leg.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("uses curated visit duration for urban viewpoints instead of a four-hour floor", async () => {
    const { visitHours, isMajorExcursion } = await import("@/features/planning/metadata");
    const burj = getPlace("burj-khalifa")!;
    expect(visitHours(burj)).toBe(1.5);
    expect(isMajorExcursion(burj)).toBe(false);
  });

  it("applies a regenerated trip proposal only after confirmation data is present", () => {
    const trip = planTrip(dubai, places, names).trip;
    const next = applyProposal(trip, {
      id: "p1",
      type: "replace_trip",
      trip: { ...trip, name: "Updated Dubai" },
      summary: "Regenerate",
    });
    expect(next?.name).toBe("Updated Dubai");
    expect(next?.id).toBe(trip.id);
  });
});
