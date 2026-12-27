import { describe, expect, it } from "vitest";
import { getPlace, listCountries, listPlaces } from "@/features/destinations/catalog";
import { buildDraftTrip, type DraftAnswers } from "@/features/itineraries/draft";
import { reviewCritique } from "@/features/planning/critique";
import { planTrip } from "@/features/planning/engine";
import { estimateTravel } from "@/features/planning/travel";
import { tripSchema } from "@/lib/validation/trip";
import type { Place } from "@/types/domain";

const names = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const places = listPlaces();

const answers = (overrides: Partial<DraftAnswers> = {}): DraftAnswers => ({
  countries: ["CH"],
  days: 6,
  startDate: "2027-06-14",
  travelers: 2,
  mode: "transit",
  pace: "balanced",
  interests: [],
  ...overrides,
});

function plan(overrides: Partial<DraftAnswers> = {}) {
  return planTrip(answers(overrides), places, names);
}

function slugsOf(trip: { days: { stops: { placeSlug: string }[]; stay?: string }[] }) {
  return trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug));
}

function staysOf(trip: { days: { stay?: string }[] }) {
  return trip.days.flatMap((d) => (d.stay ? [d.stay] : []));
}

function uniqueStays(trip: { days: { stay?: string }[] }) {
  return [...new Set(staysOf(trip))];
}

function regionsOf(trip: { days: { stops: { placeSlug: string }[]; stay?: string }[] }) {
  const slugs = [...slugsOf(trip), ...staysOf(trip)];
  return new Set(slugs.map((s) => getPlace(s)?.region).filter(Boolean));
}

function countriesOf(trip: { days: { stops: { placeSlug: string }[] }[] }) {
  return new Set(slugsOf(trip).map((s) => getPlace(s)!.countryCode));
}

function stayChanges(trip: { days: { stay?: string }[] }) {
  const stays = staysOf(trip);
  return stays.slice(1).filter((s, i) => s !== stays[i]).length;
}

function place(slug: string): Place {
  const found = getPlace(slug);
  if (!found) throw new Error(slug);
  return found;
}

describe("travel estimates", () => {
  it("labels planning travel as an estimate and treats island hops as slower than a same-town hop", () => {
    const local = estimateTravel(place("zurich"), place("swiss-national-museum"), "transit");
    const island = estimateTravel(place("male"), place("maafushi"), "transit");
    const longHaul = estimateTravel(place("bangkok"), place("phuket"), "transit");
    expect(local.verification).toBe("estimate");
    expect(island.verification).toBe("estimate");
    expect(island.durationMin).toBeGreaterThan(local.durationMin);
    expect(island.notes.join(" ")).toMatch(/estimate|unverified|ferry|boat|transfer/i);
    expect(longHaul.durationMin).toBeLessThan(360);
    expect(longHaul.notes.join(" ")).toMatch(/long-haul|unverified/i);
  });

  it("does not treat a far same-country pair as a short local hop", () => {
    const near = estimateTravel(place("amsterdam"), place("haarlem"), "transit");
    const far = estimateTravel(place("amsterdam"), place("maastricht"), "transit");
    expect(far.durationMin).toBeGreaterThan(near.durationMin * 2);
  });
});

describe("planTrip quality cases", () => {
  it("is deterministic for the same answers and catalogue", () => {
    const a = plan();
    const b = plan();
    expect(slugsOf(a.trip)).toEqual(slugsOf(b.trip));
    expect(staysOf(a.trip)).toEqual(staysOf(b.trip));
  });

  it("builds a valid Switzerland week with regional bases and no empty days", () => {
    const { trip, warnings, quality } = plan();
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.days).toHaveLength(6);
    expect(trip.days.every((d) => d.stops.length > 0)).toBe(true);
    expect(quality.emptyDays).toBe(0);
    expect(warnings.join(" ")).not.toMatch(/35 km/);

    const visited = new Set(slugsOf(trip));
    expect([...visited].some((s) => ["zurich", "lucerne", "interlaken", "lauterbrunnen", "grindelwald"].includes(s))).toBe(true);
    expect(regionsOf(trip).size).toBeGreaterThanOrEqual(2);
    expect(uniqueStays(trip).length).toBeLessThanOrEqual(3);
    expect(stayChanges(trip)).toBeLessThanOrEqual(3);
    trip.days.slice(0, -1).forEach((d) => expect(getPlace(d.stay!)?.kind).toBe("destination"));

    expect(slugsOf(trip)).toContain("jungfraujoch");
    expect(slugsOf(trip).some((s) => s === "lake-lucerne" || s === "mount-pilatus" || s === "rigi")).toBe(true);
    const jungfrauDay = trip.days.find((d) => d.stops.some((s) => s.placeSlug === "jungfraujoch"));
    if (jungfrauDay) {
      const others = jungfrauDay.stops.filter((s) => s.placeSlug !== "jungfraujoch" && getPlace(s.placeSlug)?.kind === "attraction");
      expect(others.length).toBeLessThanOrEqual(1);
    }

    const order = uniqueStays(trip);
    if (order.includes("zurich") && order.includes("lucerne") && order.some((s) => ["interlaken", "lauterbrunnen", "grindelwald"].includes(s))) {
      expect(order.indexOf("zurich")).toBeLessThan(order.indexOf("lucerne"));
    }
  });

  it("gives a first Swiss visit real Zurich sights and an Oberland village without requiring interests", () => {
    const { trip } = plan({ days: 8, interests: [] });
    const day1 = trip.days[0].stops.map((s) => s.placeSlug);
    expect(day1).toContain("zurich");
    // 14 June 2027 is a Monday: Zurich's museums that close on Mondays are not planned there.
    expect(day1).not.toContain("lucerne");
    const visited = slugsOf(trip);
    expect(visited.some((s) => ["grindelwald", "wengen", "murren", "lauterbrunnen"].includes(s))).toBe(true);
    expect(visited.some((s) => ["wengen", "murren", "staubbach-falls", "trummelbach-falls"].includes(s))).toBe(true);
    expect(visited).toContain("jungfraujoch");
    expect(day1).not.toContain("chapel-bridge");
  });

  it("keeps a seven-day Italy trip inside reachable regions", () => {
    const { trip } = plan({ countries: ["IT"], days: 7, startDate: "2027-05-10" });
    const dests = uniqueStays(trip).map((s) => getPlace(s)!);
    const regions = new Set(dests.map((p) => p.region));
    expect(regions.size).toBeLessThanOrEqual(3);
    expect(dests.some((p) => p.slug === "palermo" || p.slug === "taormina")).toBe(false);
    const nights = staysOf(trip);
    const major = ["rome", "florence", "venice", "milan", "naples"];
    expect(major.some((slug) => nights.filter((s) => s === slug).length >= 2)).toBe(true);
    expect(trip.days.every((d) => d.stops.length > 0)).toBe(true);
  });

  it("keeps Bangkok on a Thailand beach trip and limits island hopping", () => {
    const { trip } = plan({ countries: ["TH"], days: 10, startDate: "2027-01-10", interests: ["beach"] });
    const visited = slugsOf(trip);
    expect(visited).toContain("bangkok");
    const stays = uniqueStays(trip).map((s) => getPlace(s)!);
    expect(stays.some((p) => p.category === "beach" || p.region === "Phuket" || p.region === "Krabi")).toBe(true);
    const beachBases = stays.filter((p) => p.category === "beach");
    expect(beachBases.length).toBeLessThanOrEqual(2);
    expect(stays.length).toBeLessThanOrEqual(3);
    expect(slugsOf(trip)).not.toContain("chiang-mai");
    const planned = plan({ countries: ["TH"], days: 10, startDate: "2027-01-10", interests: ["beach"] });
    expect(planned.plan.days.every((d) => d.travelMin <= 360)).toBe(true);
    expect(planned.plan.days.some((d) => d.travelMin > 180 && d.visitHours > 3)).toBe(false);
  });

  it("plans a compact four-day Netherlands trip", () => {
    const { trip } = plan({ countries: ["NL"], days: 4, startDate: "2027-04-12" });
    expect(slugsOf(trip)).toContain("amsterdam");
    expect(uniqueStays(trip).length).toBeLessThanOrEqual(2);
    expect(uniqueStays(trip)).not.toContain("maastricht");
    expect(trip.days.every((d) => d.stops.length > 0)).toBe(true);
    expect(slugsOf(trip).some((s) => ["haarlem", "zaanse-schans", "keukenhof", "utrecht", "leiden"].includes(s))).toBe(true);
  });

  it("does not invent Maldives ferry hops across many atolls", () => {
    const { trip, warnings } = plan({ countries: ["MV"], days: 5, startDate: "2027-02-08" });
    const stayRegions = new Set(uniqueStays(trip).map((s) => getPlace(s)!.region));
    expect(stayRegions.size).toBeLessThanOrEqual(2);
    expect(uniqueStays(trip)).toContain("male");
    expect(staysOf(trip).at(-1)).toBe("male");
    expect(trip.days.at(-2)?.stay).toBe("male");
    expect(warnings.join(" ") + trip.notes).toMatch(/estimate|unverified|transfer|ferry|boat/i);
    expect(trip.days.every((d) => d.stops.length > 0)).toBe(true);
  });

  it("uses one base for a three-day city break", () => {
    const { trip } = plan({ countries: ["FR"], days: 3, startDate: "2027-09-03" });
    expect(uniqueStays(trip)).toHaveLength(1);
    expect(stayChanges(trip)).toBe(0);
    expect(Math.max(...trip.days.map((d) => d.stops.length))).toBeLessThanOrEqual(4);
  });

  it("does not force every selected country into a short multi-country trip", () => {
    const { trip, warnings } = plan({ countries: ["CH", "IT", "FR", "ES"], days: 6 });
    expect(countriesOf(trip).size).toBeLessThan(4);
    expect(warnings.join(" ")).toMatch(/wasn't room|could not fit|not enough days/i);
  });

  it("keeps a twelve-day two-country trip in a sensible order", () => {
    const { trip, warnings } = plan({ countries: ["CH", "IT"], days: 12, startDate: "2027-06-02" });
    expect(countriesOf(trip)).toEqual(new Set(["CH", "IT"]));
    expect(warnings.join(" ")).not.toMatch(/wasn't room/);
    const countryOrder = slugsOf(trip).map((s) => getPlace(s)!.countryCode);
    const switches = countryOrder.slice(1).filter((c, i) => c !== countryOrder[i]).length;
    expect(switches).toBeLessThanOrEqual(2);
    // Italy gets real depth: several towns, or two well-connected bases with several days each.
    const italianTowns = new Set(slugsOf(trip).map((s) => getPlace(s)!).filter((p) => p.countryCode === "IT").map((p) => p.parentSlug ?? p.slug));
    const italianBases = uniqueStays(trip).filter((s) => getPlace(s)?.countryCode === "IT");
    expect(italianTowns.size >= 3 || italianBases.length >= 2).toBe(true);
  });

  it("avoids treating a winter mountain trip as a summer sightseeing list", () => {
    const { trip, warnings } = plan({ countries: ["CH"], days: 6, startDate: "2027-01-12", interests: ["mountain"] });
    const visited = slugsOf(trip);
    expect(visited).not.toContain("mount-pilatus");
    expect(visited).not.toContain("lake-brienz");
    expect(warnings.join(" ") + trip.notes + trip.days.map((d) => d.note).join(" ")).toMatch(/season|winter|unverified|weather/i);
  });

  it("respects low walking tolerance", () => {
    const easy = plan({ walkingTolerance: "low" });
    const open = plan({ walkingTolerance: "high", interests: ["mountain"] });
    const demanding = (trip: typeof easy.trip) =>
      slugsOf(trip).filter((s) => {
        const p = getPlace(s)!;
        return p.category === "mountain" || p.category === "nature";
      }).length;
    expect(demanding(easy.trip)).toBeLessThanOrEqual(demanding(open.trip));
    expect(slugsOf(easy.trip)).not.toContain("jungfraujoch");
    expect(easy.warnings.join(" ") + easy.trip.notes).toMatch(/walk/i);
  });

  it("keeps late arrival and early departure days light", () => {
    const { trip, assumptions } = plan({
      arrivalPlace: "zurich",
      departurePlace: "zurich",
      arrivalTime: "18:30",
      departureTime: "08:10",
    });
    expect(trip.days[0].stops.length).toBeLessThanOrEqual(2);
    expect(trip.days.at(-1)!.stops.length).toBeLessThanOrEqual(2);
    const lastStay = trip.days.at(-2)?.stay;
    expect(lastStay).toBeTruthy();
    const last = getPlace(lastStay!)!;
    const zurich = place("zurich");
    const hop = estimateTravel(last, zurich, "transit");
    expect(hop.durationMin).toBeLessThanOrEqual(150);
    expect(assumptions.join(" ")).toMatch(/arriv|depart/i);
  });
});

describe("critique", () => {
  it("rejects invented places and accepts a curated replacement", () => {
    const planned = plan();
    const result = reviewCritique(planned.plan, places, [
      { op: "replace-stop", dayIndex: 0, fromSlug: planned.trip.days[0].stops[0]?.placeSlug, toSlug: "not-a-real-place" },
      { op: "replace-stop", dayIndex: 1, fromSlug: planned.trip.days[1].stops[0]?.placeSlug, toSlug: "kunsthaus-zurich" },
    ]);
    expect(result.rejected).toHaveLength(1);
    expect(result.accepted.some((s) => s.toSlug === "kunsthaus-zurich")).toBe(true);
  });
});

describe("buildDraftTrip", () => {
  it("still returns a named draft from the Plan a trip answers", () => {
    const { trip, warnings } = buildDraftTrip(answers(), places, names);
    expect(trip.name).toBe("Switzerland in June");
    expect(trip.days).toHaveLength(6);
    expect(warnings).toBeDefined();
    expect(tripSchema.safeParse(trip).success).toBe(true);
  });
});
