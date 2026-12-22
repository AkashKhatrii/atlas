import { describe, expect, it } from "vitest";
import { addExpense, setLegMode, setStay, updateDayNote, updateStopNote, updateTrip } from "@/features/itineraries/operations";
import { decodeShare, encodeShare, fromShared, shareCodeFromHash, toShared } from "@/features/itineraries/share";
import { tripSchema } from "@/lib/validation/trip";
import { slugsByDay, tripWith } from "./fixtures";

function richTrip() {
  let trip = tripWith([["zurich", "rhine-falls"], ["lucerne", "chapel-bridge"], ["interlaken"]]);
  trip = setStay(trip, trip.days[0].id, "zurich");
  trip = updateDayNote(trip, trip.days[1].id, "Boat across the lake");
  trip = updateStopNote(trip, trip.days[0].stops[0].id, "Private: hotel confirmation 1234");
  trip = setLegMode(trip, "zurich>rhine-falls", "driving");
  trip = updateTrip(trip, { notes: "Private trip notes" });
  trip = addExpense(trip, { category: "food", label: "Dinner", amount: 80, currency: "CHF", paid: true });
  return trip;
}

describe("share links", () => {
  it("round-trips the plan through a compressed code", async () => {
    const trip = richTrip();
    const shared = await decodeShare(await encodeShare(trip));
    expect(shared).not.toBeNull();
    const copy = fromShared(shared!);

    expect(tripSchema.safeParse(copy).success).toBe(true);
    expect(slugsByDay(copy)).toEqual(slugsByDay(trip));
    expect(copy.days[0].stay).toBe("zurich");
    expect(copy.days[1].note).toBe("Boat across the lake");
    expect(copy.legModes).toEqual({ "zurich>rhine-falls": "driving" });
    expect(copy.startDate).toBe(trip.startDate);
    expect(copy.id).not.toBe(trip.id);
  });

  it("leaves out expenses and private notes", () => {
    const shared = JSON.stringify(toShared(richTrip()));
    expect(shared).not.toMatch(/Private|Dinner|confirmation/);
  });

  it("keeps links short enough to paste", async () => {
    const code = await encodeShare(richTrip());
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(500);
  });

  it("rejects codes that aren't ATLAS trips", async () => {
    expect(await decodeShare("not-a-code")).toBeNull();
    expect(await decodeShare("")).toBeNull();
  });

  it("reads the code from the URL fragment", () => {
    expect(shareCodeFromHash("#t=abc_-1")).toBe("abc_-1");
    expect(shareCodeFromHash("#x=1&t=abc")).toBe("abc");
    expect(shareCodeFromHash("")).toBeNull();
  });
});
