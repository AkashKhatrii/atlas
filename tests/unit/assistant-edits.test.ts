import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyProposal } from "@/features/ai/hooks";
import { runTool } from "@/features/ai/tools";
import type { AssistantProposal } from "@/features/ai/types";
import { searchPlaces } from "@/features/destinations/catalog";
import { removeStop } from "@/features/itineraries/operations";
import { slugsByDay, tripWith } from "./fixtures";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const trip = tripWith([["zurich", "mount-titlis"], ["lucerne"], ["interlaken", "jungfraujoch"], ["zermatt", "gornergrat"]]);
const ctx = { trip, currency: "CHF" as const };

async function propose(name: string, input: unknown) {
  const out = await runTool(name, input, ctx);
  expect(out.result).not.toHaveProperty("error");
  return out.proposal as AssistantProposal;
}

describe("catalogue search", () => {
  it("finds places when the query adds generic words", () => {
    expect(searchPlaces({ q: "Mount Rigi" })[0]?.slug).toBe("rigi");
    expect(searchPlaces({ q: "Mt Titlis" })[0]?.slug).toBe("mount-titlis");
    expect(searchPlaces({ q: "Lake Brienz" }).map((p) => p.slug)).toContain("lake-brienz");
  });

  it("still finds nothing for places that aren't there", () => {
    expect(searchPlaces({ q: "Kirchbrucke" })).toEqual([]);
  });
});

describe("assistant edit proposals", () => {
  it("proposes removing a stop, and applying it removes only that stop", async () => {
    const p = await propose("remove_stop", { slug: "mount-titlis" });
    expect(p).toMatchObject({ type: "remove_stop", summary: "Remove Mount Titlis from day 1" });
    expect(slugsByDay(applyProposal(trip, p)!)).toEqual([
      ["zurich"],
      ["lucerne"],
      ["interlaken", "jungfraujoch"],
      ["zermatt", "gornergrat"],
    ]);
  });

  it("moves a stop to another day and position", async () => {
    const p = await propose("move_stop", { slug: "gornergrat", to_day_number: 3, position: 1 });
    expect(p.summary).toBe("Move Gornergrat from day 4 to day 3 (stop 1)");
    expect(slugsByDay(applyProposal(trip, p)!)).toEqual([
      ["zurich", "mount-titlis"],
      ["lucerne"],
      ["gornergrat", "interlaken", "jungfraujoch"],
      ["zermatt"],
    ]);
  });

  it("moves a whole day", async () => {
    const p = await propose("move_day", { day_number: 3, to_day_number: 4 });
    expect(slugsByDay(applyProposal(trip, p)!)).toEqual([
      ["zurich", "mount-titlis"],
      ["lucerne"],
      ["zermatt", "gornergrat"],
      ["interlaken", "jungfraujoch"],
    ]);
  });

  it("appends notes to a day or a stop without losing what's there", async () => {
    const dayNote = await propose("add_note", { day_number: 3, note: "If cloudy, swap with day 4." });
    const withDay = applyProposal({ ...trip, days: trip.days.map((d, i) => (i === 2 ? { ...d, note: "Early start" } : d)) }, dayNote)!;
    expect(withDay.days[2].note).toBe("Early start\nIf cloudy, swap with day 4.");

    const stopNote = await propose("add_note", { day_number: 4, slug: "zermatt", note: "Matterhorn view from the Kirchbrücke." });
    expect(applyProposal(trip, stopNote)!.days[3].stops[0].note).toBe("Matterhorn view from the Kirchbrücke.");
  });

  it("adds a place at a given position", async () => {
    const p = await propose("add_destination_to_trip", { slug: "rigi", day_number: 2, position: 1 });
    expect(slugsByDay(applyProposal(trip, p)!)[1]).toEqual(["rigi", "lucerne"]);
  });

  it("reports stops that aren't there or are ambiguous instead of guessing", async () => {
    expect((await runTool("remove_stop", { slug: "rigi" }, ctx)).result).toMatchObject({ error: expect.stringMatching(/not a stop/) });
    const twice = tripWith([["lucerne"], ["lucerne"]]);
    expect((await runTool("remove_stop", { slug: "lucerne" }, { ...ctx, trip: twice })).result).toMatchObject({
      error: expect.stringMatching(/days 1 and 2/),
    });
    expect((await runTool("move_day", { day_number: 9, to_day_number: 1 }, ctx)).result).toMatchObject({
      error: expect.stringMatching(/no day 9/),
    });
  });

  it("goes stale when the trip changed since the proposal", async () => {
    const p = await propose("move_stop", { slug: "gornergrat", to_day_number: 1 });
    const gornergrat = trip.days[3].stops[1].id;
    expect(applyProposal(removeStop(trip, gornergrat), p)).toBeNull();
  });
});
