import { describe, expect, it } from "vitest";
import {
  addDay,
  applyOrder,
  dayDate,
  deriveLegs,
  diffLegs,
  legKey,
  legRequestId,
  moveDay,
  moveStop,
  removeDay,
  removeStop,
  setLegMode,
  updateStopNote,
} from "@/features/itineraries/operations";
import { tripSchema } from "@/lib/validation/trip";
import { slugsByDay, tripWith } from "./fixtures";

describe("itinerary operations", () => {
  it("never mutates the input trip", () => {
    const trip = tripWith([["zurich", "lucerne"], ["interlaken"]]);
    const snapshot = structuredClone(trip);
    moveStop(trip, trip.days[0].stops[0].id, trip.days[1].id, 1);
    removeDay(trip, trip.days[0].id);
    setLegMode(trip, legKey("zurich", "lucerne"), "driving");
    expect(trip).toEqual(snapshot);
  });

  it("moves a whole day, keeping its stops and note, and re-dates the legs", () => {
    const trip = tripWith([["zurich", "interlaken"], ["lucerne"], ["grindelwald"]]);
    trip.days[2] = { ...trip.days[2], note: "Glacier walk" };
    const moved = moveDay(trip, trip.days[2].id, 0);
    expect(slugsByDay(moved)).toEqual([["grindelwald"], ["zurich", "interlaken"], ["lucerne"]]);
    expect(moved.days[0].note).toBe("Glacier walk");
    expect(moved.days.map((d) => d.id)).toEqual([trip.days[2].id, trip.days[0].id, trip.days[1].id]);
    const legs = deriveLegs(moved);
    expect(legs[0]).toMatchObject({ fromSlug: "grindelwald", toSlug: "zurich", date: dayDate(moved, 1) });
    expect(moveDay(trip, trip.days[0].id, 0)).toBe(trip);
    expect(slugsByDay(moveDay(trip, trip.days[0].id, 99))).toEqual([["lucerne"], ["grindelwald"], ["zurich", "interlaken"]]);
  });

  it("reorders within a day", () => {
    const trip = tripWith([["zurich", "lucerne", "chapel-bridge"]]);
    const moved = moveStop(trip, trip.days[0].stops[2].id, trip.days[0].id, 0);
    expect(slugsByDay(moved)).toEqual([["chapel-bridge", "zurich", "lucerne"]]);
  });

  it("moves stops between days and keeps the stop id and note", () => {
    let trip = tripWith([["zurich", "lucerne"], ["interlaken"]]);
    const stopId = trip.days[0].stops[1].id;
    trip = updateStopNote(trip, stopId, "Hotel near the station");
    const moved = moveStop(trip, stopId, trip.days[1].id, 1);
    expect(slugsByDay(moved)).toEqual([["zurich"], ["interlaken", "lucerne"]]);
    expect(moved.days[1].stops[1]).toMatchObject({ id: stopId, note: "Hotel near the station" });
  });

  it("clamps out-of-range drop indexes and ignores unknown targets", () => {
    const trip = tripWith([["zurich"], []]);
    expect(slugsByDay(moveStop(trip, trip.days[0].stops[0].id, trip.days[1].id, 99))).toEqual([[], ["zurich"]]);
    expect(moveStop(trip, "nope", trip.days[1].id, 0)).toBe(trip);
    expect(moveStop(trip, trip.days[0].stops[0].id, "nope", 0)).toBe(trip);
  });

  it("removing a day keeps its stops on the previous day unless asked to drop them", () => {
    const trip = tripWith([["zurich"], ["lucerne", "chapel-bridge"], ["interlaken"]]);
    expect(slugsByDay(removeDay(trip, trip.days[1].id))).toEqual([["zurich", "lucerne", "chapel-bridge"], ["interlaken"]]);
    expect(slugsByDay(removeDay(trip, trip.days[1].id, { dropStops: true }))).toEqual([["zurich"], ["interlaken"]]);
    // Day 1's stops move forward to the new day 1.
    expect(slugsByDay(removeDay(trip, trip.days[0].id))).toEqual([["lucerne", "chapel-bridge", "zurich"], ["interlaken"]]);
  });

  it("refuses to remove the last day", () => {
    const trip = tripWith([["zurich"]]);
    expect(removeDay(trip, trip.days[0].id)).toBe(trip);
  });

  it("inserts days after a given index", () => {
    const trip = tripWith([["zurich"], ["lucerne"]]);
    const next = addDay(trip, 0);
    expect(slugsByDay(next)).toEqual([["zurich"], [], ["lucerne"]]);
  });

  it("only stores leg modes that differ from the trip default", () => {
    const trip = tripWith([["zurich", "lucerne"]]);
    const key = legKey("zurich", "lucerne");
    const driving = setLegMode(trip, key, "driving");
    expect(driving.legModes).toEqual({ [key]: "driving" });
    expect(setLegMode(driving, key, "transit").legModes).toEqual({});
  });

  it("applies a new order while keeping ids and notes", () => {
    let trip = tripWith([["zurich", "lucerne"], ["interlaken"]]);
    trip = updateStopNote(trip, trip.days[0].stops[1].id, "note");
    const lucerneId = trip.days[0].stops[1].id;
    const next = applyOrder(trip, [["lucerne"], ["zurich", "interlaken"]]);
    expect(slugsByDay(next)).toEqual([["lucerne"], ["zurich", "interlaken"]]);
    expect(next.days[0].stops[0]).toMatchObject({ id: lucerneId, note: "note" });
  });

  it("produces trips that pass the persistence schema", () => {
    const trip = removeStop(tripWith([["zurich", "lucerne"]]), "missing");
    expect(tripSchema.safeParse(trip).success).toBe(true);
  });

  it("dates days from the start date across month boundaries", () => {
    const trip = tripWith([[]], { startDate: "2027-06-30" });
    expect(dayDate(trip, 0)).toBe("2027-06-30");
    expect(dayDate(trip, 2)).toBe("2027-07-02");
    expect(dayDate({ ...trip, startDate: null }, 1)).toBeNull();
  });
});

describe("legs", () => {
  it("derives legs across day boundaries and skips repeated consecutive places", () => {
    const trip = tripWith([["zurich", "zurich", "lucerne"], ["interlaken"]]);
    const legs = deriveLegs(trip);
    expect(legs.map((l) => [l.key, l.dayIndex, l.date])).toEqual([
      ["zurich>lucerne", 0, "2027-06-14"],
      ["lucerne>interlaken", 1, "2027-06-15"],
    ]);
    expect(legs.every((l) => l.mode === "transit")).toBe(true);
  });

  it("re-routes only the legs that changed when a stop moves", () => {
    const before = tripWith([
      ["zurich", "lucerne"],
      ["interlaken", "lauterbrunnen", "grindelwald"],
    ]);
    const grindelwald = before.days[1].stops[2].id;
    const after = moveStop(before, grindelwald, before.days[1].id, 1);
    const diff = diffLegs(deriveLegs(before), deriveLegs(after));
    expect(diff.removed.map((l) => l.key).sort()).toEqual(["interlaken>lauterbrunnen", "lauterbrunnen>grindelwald"]);
    expect(diff.added.map((l) => l.key).sort()).toEqual(["grindelwald>lauterbrunnen", "interlaken>grindelwald"]);
    expect(diff.unchanged.map((l) => l.key)).toEqual(["zurich>lucerne", "lucerne>interlaken"]);
  });

  it("treats a mode change or a date change as a new route request", () => {
    const trip = tripWith([["zurich", "lucerne"]]);
    const [leg] = deriveLegs(trip);
    const [driving] = deriveLegs(setLegMode(trip, leg.key, "driving"));
    const [moved] = deriveLegs({ ...trip, startDate: "2027-06-15" });
    expect(legRequestId(driving)).not.toBe(legRequestId(leg));
    expect(legRequestId(moved)).not.toBe(legRequestId(leg));
  });
});
