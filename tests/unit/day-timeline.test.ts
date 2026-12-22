import { describe, expect, it } from "vitest";
import { getPlace } from "@/features/destinations/catalog";
import {
  addStop,
  deriveLegs,
  moveStop,
  removeStop,
  replaceStopPlace,
  setStopCompleted,
  setStopReservation,
  setStopTiming,
  updateDayInstructions,
  updateStopNote,
  updateTripInstructions,
  upsertDayItem,
} from "@/features/itineraries/operations";
import { preserveTravellerNotes } from "@/features/itineraries/preserve";
import {
  buildDayTimeline,
  parseInstructions,
  parseOpeningHours,
  toMinutes,
  type DayTimeline,
  type TimelineLeg,
  type TimelinePlace,
} from "@/features/itineraries/timeline";
import type { NightStay, Trip } from "@/features/itineraries/types";
import { tripSchema } from "@/lib/validation/trip";
import { tripWith } from "./fixtures";

/** Every leg routed at a fixed, live-labelled duration so the schedule is deterministic. */
function routed(trip: Trip, stays: (NightStay | null)[] = [], minutes = 20): TimelineLeg[] {
  return deriveLegs(trip, stays).map((leg) => ({ leg, route: { durationMin: minutes, distanceKm: 8, verification: "live" } }));
}

function timeline(trip: Trip, dayIndex = 0, opts: { stays?: (NightStay | null)[]; legs?: TimelineLeg[]; overrides?: Record<string, Partial<TimelinePlace>> } = {}): DayTimeline {
  const stays = opts.stays ?? [];
  return buildDayTimeline({
    trip,
    dayIndex,
    place: (slug) => {
      const place = getPlace(slug);
      return place ? { ...place, ...opts.overrides?.[slug] } : undefined;
    },
    legs: opts.legs ?? routed(trip, stays),
    stays,
    date: "2027-06-14",
  });
}

const visits = (t: DayTimeline) => t.items.filter((i) => i.type === "visit");
const assertChronological = (t: DayTimeline) => {
  for (let i = 1; i < t.items.length; i++) expect(t.items[i].start).toBeGreaterThanOrEqual(t.items[i - 1].start);
};

describe("parseInstructions", () => {
  it("reads common traveller constraints", () => {
    const parsed = parseInstructions([
      "Don't schedule anything before 10 AM",
      "Prefer vegetarian restaurants. Avoid religious attractions. Keep it relaxed, minimise walking. Back by 6pm",
    ]);
    expect(parsed.earliestStart).toBe(600);
    expect(parsed.latestEnd).toBe(18 * 60);
    expect(parsed).toMatchObject({ vegetarian: true, avoidReligious: true, relaxed: true, minimalWalking: true });
    expect(parsed.applied.length).toBeGreaterThanOrEqual(5);
  });

  it("is empty for no instructions", () => {
    expect(parseInstructions([undefined, ""]).applied).toEqual([]);
  });
});

describe("parseOpeningHours", () => {
  it("parses a single daily range and refuses anything ambiguous", () => {
    expect(parseOpeningHours("09:00–18:00")).toEqual({ open: 540, close: 1080 });
    expect(parseOpeningHours("Daily 9am - 6pm")).toEqual({ open: 540, close: 1080 });
    expect(parseOpeningHours("Mon–Fri 9:00–17:00, Sat 10:00–14:00")).toBeNull();
    expect(parseOpeningHours("Varies by season")).toBeNull();
  });
});

describe("buildDayTimeline", () => {
  it("orders a Swiss day chronologically with travel, lunch and dinner", () => {
    const trip = tripWith([["lucerne", "chapel-bridge", "mount-pilatus"]]);
    const t = timeline(trip);
    assertChronological(t);
    const kinds = t.items.map((i) => i.type);
    expect(kinds).toContain("meal");
    expect(t.items.filter((i) => i.type === "meal").map((i) => i.type === "meal" && i.meal)).toEqual(["lunch", "dinner"]);
    expect(visits(t)).toHaveLength(3);
    // Travel time comes from the routed legs only.
    expect(t.travelMin).toBe(40);
    expect(t.hasPendingTravel).toBe(false);
    // Catalogue guidance drives visit length and is labelled as such.
    const pilatus = visits(t).find((v) => v.type === "visit" && v.stop.placeSlug === "mount-pilatus");
    expect(pilatus?.type === "visit" && pilatus.durationSource).toBe("guide");
  });

  it("labels unrouted legs as pending instead of inventing a travel time", () => {
    const trip = tripWith([["colosseum", "roman-forum"]]);
    const t = timeline(trip, 0, { legs: deriveLegs(trip, []).map((leg) => ({ leg })) });
    const travel = t.items.find((i) => i.type === "travel");
    expect(travel?.type === "travel" && travel.verification).toBe("pending");
    expect(travel?.type === "travel" && travel.durationMin).toBeNull();
    expect(t.hasPendingTravel).toBe(true);
    expect(t.travelMin).toBe(0);
  });

  it("respects a 'nothing before 10 AM' trip instruction", () => {
    const trip = updateTripInstructions(tripWith([["burj-khalifa", "dubai-mall"]]), "Don't schedule anything before 10 AM");
    const t = timeline(trip);
    expect(Math.min(...visits(t).map((v) => v.start))).toBeGreaterThanOrEqual(600);
    expect(t.instructions.applied).toContain("Starts no earlier than 10:00");
  });

  it("keeps a traveller's fixed time and flags what it collides with", () => {
    let trip = tripWith([["colosseum", "roman-forum", "pantheon-rome"]]);
    const forum = trip.days[0].stops[1].id;
    trip = setStopTiming(trip, forum, { startTime: "09:30" });
    const t = timeline(trip);
    const visit = visits(t).find((v) => v.id === forum);
    expect(visit?.start).toBe(toMinutes("09:30"));
    expect(t.conflicts.some((c) => c.stopId === forum && /can't arrive/.test(c.message))).toBe(true);
  });

  it("checks verified opening hours, and only when they are recorded", () => {
    const trip = tripWith([["louvre-abu-dhabi"]]);
    const late = setStopTiming(trip, trip.days[0].stops[0].id, { startTime: "17:00" });
    const withHours = timeline(late, 0, { overrides: { "louvre-abu-dhabi": { openingHours: { label: "10:00–18:30", sourceUrl: "https://www.louvreabudhabi.ae/" } } } });
    expect(withHours.conflicts.some((c) => c.id.startsWith("hours-"))).toBe(true);
    const unknown = timeline(late, 0, { overrides: { "louvre-abu-dhabi": { openingHours: undefined } } });
    expect(unknown.conflicts.some((c) => c.id.startsWith("hours-"))).toBe(false);
    // An unfixed visit waits for opening time rather than starting before it.
    const early = timeline(trip, 0, { overrides: { "louvre-abu-dhabi": { openingHours: { label: "10:00–18:30" } } } });
    expect(visits(early)[0].start).toBe(600);
  });

  it("flags religious sites when instructions say to avoid them", () => {
    const base = tripWith([["sheikh-zayed-grand-mosque", "louvre-abu-dhabi"]]);
    const trip = updateDayInstructions(base, base.days[0].id, "Avoid religious attractions");
    expect(timeline(trip).conflicts.some((c) => c.id.startsWith("religious-"))).toBe(true);
  });

  it("puts a reservation at its booked time", () => {
    let trip = tripWith([["vatican-museums", "st-peters-basilica"]]);
    const id = trip.days[0].stops[0].id;
    trip = setStopReservation(trip, id, { confirmed: true, time: "11:00", ref: "VAT-123" });
    const visit = visits(timeline(trip)).find((v) => v.id === id);
    expect(visit?.type === "visit" && visit.fixed).toBe("reservation");
    expect(visit?.start).toBe(660);
  });

  it("supports a skipped lunch, a named restaurant and free time", () => {
    let trip = tripWith([["uffizi", "galleria-dell-accademia"]]);
    const day = trip.days[0].id;
    trip = upsertDayItem(trip, day, { id: "lunch-1", kind: "meal", meal: "lunch", skipped: true });
    trip = upsertDayItem(trip, day, {
      id: "dinner-1",
      kind: "meal",
      meal: "dinner",
      time: "20:00",
      restaurants: [{ id: "r1", kind: "venue", name: "Trattoria (my pick)", provenance: "user" }],
    });
    trip = upsertDayItem(trip, day, { id: "free-1", kind: "free", title: "Gelato break", durationMin: 30 });
    const t = timeline(trip);
    const meals = t.items.filter((i) => i.type === "meal");
    expect(meals.map((m) => m.type === "meal" && m.meal)).toEqual(["dinner"]);
    const dinner = meals[0];
    expect(dinner.start).toBe(20 * 60);
    expect(dinner.type === "meal" && dinner.suggestions[0].name).toBe("Trattoria (my pick)");
    expect(t.items.some((i) => i.type === "custom" && i.item.title === "Gelato break")).toBe(true);
    assertChronological(t);
  });

  it("suggests sourced dining areas and rotates them across days", () => {
    const trip = tripWith([["colosseum"], ["vatican-museums"]]);
    const lunchOf = (t: DayTimeline) => t.items.find((i) => i.type === "meal" && i.meal === "lunch");
    const a = lunchOf(timeline(trip, 0));
    const b = lunchOf(timeline(trip, 1));
    if (a?.type === "meal" && a.suggestions.length) {
      expect(a.suggestions.every((s) => s.provenance === "research" && s.kind === "area")).toBe(true);
      expect(a.suggestions.every((s) => !s.rating)).toBe(true);
      expect(b?.type === "meal" && b.suggestions[0].id).not.toBe(a.suggestions[0].id);
    }
  });

  it("adds check-out and check-in when the base changes", () => {
    const trip = tripWith([["lucerne"], ["interlaken", "lake-brienz"]]);
    const stays: NightStay[] = [
      { slug: "lucerne", chosen: true },
      { slug: "interlaken", chosen: true },
    ];
    const t = timeline(trip, 1, { stays });
    expect(t.items[0].type).toBe("checkout");
    expect(t.items.some((i) => i.type === "checkin")).toBe(true);
    expect(t.tips.some((tip) => tip.id === "luggage")).toBe(true);
  });

  it("warns when a day overruns and names the stop to move", () => {
    const trip = tripWith([["jungfraujoch", "mount-titlis", "lake-brienz", "staubbach-falls"]]);
    const t = timeline(trip, 0, { legs: routed(trip, [], 60) });
    const overrun = t.conflicts.find((c) => c.id.startsWith("overrun-"));
    expect(overrun?.message).toMatch(/consider moving/);
  });

  it("gives grounded advice rather than filler", () => {
    const trip = tripWith([["colosseum", "roman-forum", "trevi-fountain", "pantheon-rome"]]);
    const t = timeline(trip);
    expect(t.tips.some((tip) => tip.kind === "priority" && /Colosseum/.test(tip.text))).toBe(true);
    expect(t.tips.some((tip) => tip.kind === "booking" && /^Colosseum:/.test(tip.text))).toBe(true);
    for (const tip of t.tips) expect(tip.text).not.toMatch(/enjoy your day|have fun/i);
  });
});

describe("editing operations", () => {
  it("moves a stop across days and both days' legs update", () => {
    let trip = tripWith([["lucerne", "chapel-bridge"], ["interlaken", "lake-brienz"]]);
    const before = deriveLegs(trip, []);
    const moving = trip.days[0].stops[1].id;
    trip = moveStop(trip, moving, trip.days[1].id, 1);
    expect(trip.days[0].stops.map((s) => s.placeSlug)).toEqual(["lucerne"]);
    expect(trip.days[1].stops.map((s) => s.placeSlug)).toEqual(["interlaken", "chapel-bridge", "lake-brienz"]);
    const after = deriveLegs(trip, []);
    expect(after.some((l) => l.toStopId === moving && l.dayIndex === 1)).toBe(true);
    expect(after.map((l) => l.key)).not.toEqual(before.map((l) => l.key));
    expect(visits(timeline(trip, 1)).map((v) => v.id)).toContain(moving);
  });

  it("adds, completes, replaces and removes stops immutably", () => {
    let trip = tripWith([["dubai-mall"]]);
    trip = addStop(trip, "burj-khalifa", trip.days[0].id, 1, { userAdded: true });
    const added = trip.days[0].stops[1];
    expect(added.userAdded).toBe(true);
    trip = setStopCompleted(trip, added.id, true);
    expect(trip.days[0].stops[1].completed).toBe(true);
    trip = updateStopNote(trip, added.id, "Sunset slot");
    trip = replaceStopPlace(trip, added.id, "dubai-frame");
    expect(trip.days[0].stops[1]).toMatchObject({ id: added.id, placeSlug: "dubai-frame", note: "Sunset slot" });
    trip = removeStop(trip, added.id);
    expect(trip.days[0].stops).toHaveLength(1);
  });

  it("clears a traveller time with null", () => {
    let trip = tripWith([["dubai-mall"]]);
    const id = trip.days[0].stops[0].id;
    trip = setStopTiming(trip, id, { startTime: "10:00", durationMin: 150 });
    expect(trip.days[0].stops[0]).toMatchObject({ startTime: "10:00", durationMin: 150 });
    trip = setStopTiming(trip, id, { startTime: null });
    expect(trip.days[0].stops[0].startTime).toBeUndefined();
    expect(trip.days[0].stops[0].durationMin).toBe(150);
  });
});

describe("regeneration and persistence", () => {
  it("keeps notes, times, completion, meals, instructions and confirmed bookings", () => {
    let previous = tripWith([["colosseum", "roman-forum"], ["vatican-museums"]]);
    const colosseum = previous.days[0].stops[0].id;
    const vatican = previous.days[1].stops[0].id;
    previous = updateStopNote(previous, colosseum, "Meet guide at gate");
    previous = setStopTiming(previous, colosseum, { startTime: "08:30" });
    previous = setStopCompleted(previous, colosseum, true);
    previous = setStopReservation(previous, vatican, { confirmed: true, time: "09:00", ref: "V-1" });
    previous = updateTripInstructions(previous, "Prefer vegetarian restaurants");
    previous = upsertDayItem(previous, previous.days[0].id, { id: "l1", kind: "meal", meal: "lunch", skipped: true });

    // A regenerated plan that dropped the Vatican and reshuffled day 1.
    const regenerated = tripWith([["roman-forum", "colosseum", "trevi-fountain"], ["pantheon-rome"]]);
    const kept = preserveTravellerNotes(previous, regenerated);
    const col = kept.days[0].stops.find((s) => s.placeSlug === "colosseum")!;
    expect(col).toMatchObject({ note: "Meet guide at gate", startTime: "08:30", completed: true });
    expect(kept.days[1].stops.some((s) => s.placeSlug === "vatican-museums" && s.reservation?.confirmed)).toBe(true);
    expect(kept.instructions).toBe("Prefer vegetarian restaurants");
    expect(kept.days[0].items?.[0]).toMatchObject({ kind: "meal", skipped: true });
  });

  it("loads trips saved before day plans existed and validates the new fields", () => {
    const legacy = {
      id: "trip_1",
      name: "Old trip",
      startDate: "2026-05-01",
      travelers: 2,
      defaultMode: "transit",
      legModes: {},
      days: [{ id: "d1", note: "Old note", stops: [{ id: "s1", placeSlug: "lucerne", note: "Hi" }] }],
      expenses: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    expect(tripSchema.safeParse(legacy).success).toBe(true);

    let trip = tripWith([["lucerne", "mount-pilatus"]]);
    trip = setStopTiming(trip, trip.days[0].stops[0].id, { startTime: "09:15", durationMin: 120 });
    trip = setStopReservation(trip, trip.days[0].stops[1].id, { confirmed: true, time: "13:00" });
    trip = upsertDayItem(trip, trip.days[0].id, { id: "m1", kind: "meal", meal: "dinner", restaurants: [{ id: "r", kind: "venue", name: "My pick", provenance: "user" }] });
    trip = updateTripInstructions(trip, "Nothing before 9");
    const parsed = tripSchema.parse(JSON.parse(JSON.stringify(trip)));
    expect(parsed).toEqual(trip);

    expect(tripSchema.safeParse({ ...trip, days: [{ ...trip.days[0], stops: [{ ...trip.days[0].stops[0], startTime: "25:00" }] }] }).success).toBe(false);
  });
});
