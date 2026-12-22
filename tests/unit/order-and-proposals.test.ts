import { describe, expect, it } from "vitest";
import { suggestOrder, travelWarnings, type OrderPoint } from "@/features/ai/order";
import { applyProposal } from "@/features/ai/hooks";
import type { AssistantProposal } from "@/features/ai/types";
import { getPlace } from "@/features/destinations/catalog";
import { addStop } from "@/features/itineraries/operations";
import { slugsByDay, tripWith } from "./fixtures";

const pt = (slug: string): OrderPoint => {
  const p = getPlace(slug);
  if (!p) throw new Error(`unknown ${slug}`);
  return { slug, coordinates: p.coordinates, parentSlug: p.parentSlug };
};

describe("suggestOrder", () => {
  it("removes zig-zags while keeping the first stop and the number of stops per day", () => {
    const days = [["zurich", "interlaken"], ["lucerne", "grindelwald"], ["lauterbrunnen"]].map((d) => d.map(pt));
    const s = suggestOrder(days);
    expect(s.changed).toBe(true);
    expect(s.afterKm).toBeLessThan(s.beforeKm);
    expect(s.slugsByDay[0][0]).toBe("zurich");
    expect(s.slugsByDay.map((d) => d.length)).toEqual([2, 2, 1]);
    expect(s.slugsByDay.flat().sort()).toEqual(
      days
        .flat()
        .map((p) => p.slug)
        .sort(),
    );
  });

  it("reports no change for an already sensible order", () => {
    const s = suggestOrder([["zurich"], ["lucerne", "chapel-bridge"], ["interlaken", "lauterbrunnen"]].map((d) => d.map(pt)));
    expect(s.changed).toBe(false);
  });

  it("keeps a destination ahead of its own attractions on the same day", () => {
    const s = suggestOrder(
      [["zurich"], ["lucerne", "chapel-bridge"], ["interlaken", "lauterbrunnen", "grindelwald", "lake-brienz"]].map((d) => d.map(pt)),
    );
    const day2 = s.slugsByDay[1];
    expect(day2.indexOf("lucerne")).toBeLessThan(day2.indexOf("chapel-bridge"));
  });

  it("flags days with too much travel", () => {
    expect(travelWarnings([120, 320, 299])).toEqual([expect.objectContaining({ dayIndex: 1 })]);
  });
});

describe("applyProposal", () => {
  const reorder = (slugs: string[][]): AssistantProposal => ({
    type: "reorder",
    id: "p",
    slugsByDay: slugs,
    summary: "",
    beforeKm: 2,
    afterKm: 1,
  });

  it("applies a reorder that still matches the trip", () => {
    const trip = tripWith([["zurich", "interlaken"], ["lucerne"]]);
    const next = applyProposal(trip, reorder([["zurich", "lucerne"], ["interlaken"]]));
    expect(next && slugsByDay(next)).toEqual([["zurich", "lucerne"], ["interlaken"]]);
  });

  it("rejects a stale reorder after the trip changed", () => {
    const trip = tripWith([["zurich", "interlaken"], ["lucerne"]]);
    const proposal = reorder([["zurich", "lucerne"], ["interlaken"]]);
    expect(applyProposal(addStop(trip, "bern", trip.days[0].id), proposal)).toBeNull();
    expect(applyProposal(tripWith([["zurich", "interlaken", "lucerne"]]), proposal)).toBeNull();
  });

  it("adds a stop to a given day, or to a new day", () => {
    const trip = tripWith([["zurich"], ["lucerne"]]);
    const add = (dayIndex: number | null): AssistantProposal => ({
      type: "add_stop",
      id: "p",
      placeSlug: "rigi",
      placeName: "Rigi",
      dayIndex,
      summary: "",
    });
    expect(slugsByDay(applyProposal(trip, add(1))!)).toEqual([["zurich"], ["lucerne", "rigi"]]);
    expect(slugsByDay(applyProposal(trip, add(null))!)).toEqual([["zurich"], ["lucerne"], ["rigi"]]);
    expect(applyProposal(trip, add(5))).toBeNull();
  });
});
