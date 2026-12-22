import { describe, expect, it } from "vitest";
import { computeBudget } from "@/features/budget/compute";
import { getPlace } from "@/features/destinations/catalog";
import { roomsFor, setRooms, tripPlaceSlugs, updateTrip } from "@/features/itineraries/operations";
import { tripSchema } from "@/lib/validation/trip";
import type { Trip } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import { tripWith } from "./fixtures";

const budgetOf = (trip: Trip) => {
  const places = new Map(tripPlaceSlugs(trip).map((s) => [s, getPlace(s)!] as [string, Place]));
  return computeBudget({ trip, places, routes: new Map(), currency: "CHF" });
};

describe("hotel rooms", () => {
  it("defaults to one room per two travellers", () => {
    expect(roomsFor({ travelers: 1 })).toBe(1);
    expect(roomsFor({ travelers: 3 })).toBe(2);
    expect(roomsFor({ travelers: 4 })).toBe(2);
    expect(roomsFor({ travelers: 3, rooms: 1 })).toBe(1);
  });

  it("keeps the choice between one room and one per traveller, and can go back to automatic", () => {
    const trip = tripWith([["zurich"]], { travelers: 3 });
    expect(setRooms(trip, 1).rooms).toBe(1);
    expect(setRooms(trip, 0).rooms).toBe(1);
    expect(setRooms(trip, 9).rooms).toBe(3);
    expect("rooms" in setRooms(setRooms(trip, 1), null)).toBe(false);
    // Fewer travellers than rooms pulls the rooms down with them.
    expect(updateTrip(setRooms(trip, 3), { travelers: 2 }).rooms).toBe(2);
  });

  it("prices lodging for the rooms booked, and says when a room is shared by more than two", () => {
    const base = tripWith([["zurich"], ["lucerne"], ["interlaken"]], { travelers: 3 });
    const auto = budgetOf(base);
    const single = budgetOf(setRooms(base, 1));
    const lodging = (b: ReturnType<typeof budgetOf>) => b.categories.accommodation.lines.reduce((s, l) => s + l.amount, 0);

    expect(auto.categories.accommodation.lines[0].detail).toBe("2 rooms for 3");
    expect(single.categories.accommodation.lines[0].detail).toBe("1 room for 3");
    expect(lodging(single)).toBeCloseTo(lodging(auto) / 2, 6);
    expect(single.categories.accommodation.lines.every((l) => l.confidence === "estimate")).toBe(true);
    expect(auto.notes.some((n) => n.includes("double room"))).toBe(false);
    expect(single.notes.some((n) => n.includes("3 people in 1 room"))).toBe(true);
    // Food is per person, so it doesn't change with the rooms.
    expect(single.categories.food.estimated).toBe(auto.categories.food.estimated);
  });

  it("validates saved room counts", () => {
    const trip = setRooms(tripWith([["zurich"]], { travelers: 3 }), 1);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(tripSchema.safeParse({ ...trip, rooms: 0 }).success).toBe(false);
    expect(tripSchema.safeParse({ ...trip, rooms: 1.5 }).success).toBe(false);
  });
});
