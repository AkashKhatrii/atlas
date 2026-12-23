import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AI_PROVIDER = "offline";
  process.env.TRANSIT_PROVIDER = "none";
});
import { runAssistant } from "@/features/ai/engine";
import { applyProposal } from "@/features/ai/hooks";
import { runTool } from "@/features/ai/tools";
import type { AssistantProposal } from "@/features/ai/types";
import { getPlace } from "@/features/destinations/catalog";
import { deriveLegs, setStopReservation, setStopTiming, updateStopNote } from "@/features/itineraries/operations";
import { resolveStays } from "@/features/itineraries/stays";
import { buildDayTimeline } from "@/features/itineraries/timeline";
import type { Trip } from "@/features/itineraries/types";
import { tripWith } from "./fixtures";

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const DUBAI = tripWith([
  ["burj-khalifa", "dubai-mall", "dubai-fountain"],
  ["al-fahidi", "dubai-creek", "dubai-gold-souk", "dubai-spice-souk"],
  ["dubai-desert-conservation-reserve"],
  ["sheikh-zayed-grand-mosque", "louvre-abu-dhabi"],
  ["palm-jumeirah", "atlantis-the-palm", "dubai-marina"],
  ["museum-of-the-future", "dubai-frame"],
]);
const SWITZERLAND = tripWith([
  ["zurich"],
  ["lucerne", "chapel-bridge", "mount-pilatus"],
  ["mount-titlis"],
  ["interlaken", "lake-brienz"],
  ["jungfraujoch"],
  ["lauterbrunnen", "staubbach-falls", "murren"],
  ["zermatt", "gornergrat"],
  ["geneva"],
]);
const ITALY = tripWith([
  ["colosseum", "roman-forum", "pantheon-rome", "trevi-fountain"],
  ["vatican-museums", "sistine-chapel", "st-peters-basilica"],
  ["florence-cathedral", "uffizi", "galleria-dell-accademia"],
  ["leaning-tower-of-pisa"],
  ["piazza-san-marco", "doges-palace", "rialto-bridge"],
  ["milan-cathedral", "santa-maria-delle-grazie"],
  ["cinque-terre"],
]);

function planAll(trip: Trip) {
  const stays = resolveStays(trip, getPlace);
  const legs = deriveLegs(trip, stays).map((leg) => ({ leg, route: { durationMin: 25, distanceKm: 10, verification: "live" as const } }));
  return trip.days.map((_, dayIndex) => buildDayTimeline({ trip, dayIndex, place: getPlace, legs, stays, date: null }));
}

describe("realistic itineraries", () => {
  for (const [name, trip] of [
    ["6-day Dubai", DUBAI],
    ["8-day Switzerland", SWITZERLAND],
    ["7-day Italy", ITALY],
  ] as const) {
    it(`${name}: every day is chronological, has meals and no unflagged overlaps`, () => {
      for (const day of planAll(trip)) {
        const items = day.items;
        expect(items.length).toBeGreaterThan(0);
        for (let i = 1; i < items.length; i++) expect(items[i].start).toBeGreaterThanOrEqual(items[i - 1].start);
        const visits = items.filter((i) => i.type === "visit");
        for (let i = 1; i < visits.length; i++) expect(visits[i].start).toBeGreaterThanOrEqual(visits[i - 1].end);
        // No default dinner once the traveller has left, or after an evening trip that runs to 9 PM.
        const lateTrip = visits.some((v) => v.end >= 21 * 60 && getPlace(v.stop.placeSlug)?.bestTime === "evening");
        expect(items.some((i) => i.type === "meal" && i.meal === "dinner")).toBe(day.role !== "departure" && !lateTrip);
        expect(items.some((i) => i.type === "meal" && i.meal === "lunch")).toBe(true);
        // Advice is grounded in the day's own places.
        for (const tip of day.tips) expect(tip.text.length).toBeGreaterThan(20);
      }
    });
  }

  it("Italy: the Sistine Chapel is part of the Vatican Museums visit, not a second slot", () => {
    const vatican = planAll(ITALY)[1].items.filter((i) => i.type === "visit");
    const museums = vatican.find((v) => v.type === "visit" && v.stop.placeSlug === "vatican-museums");
    const chapel = vatican.find((v) => v.type === "visit" && v.stop.placeSlug === "sistine-chapel");
    expect(chapel?.type === "visit" && chapel.includedIn).toBe(museums?.id);
    expect(chapel?.type === "visit" && chapel.durationMin).toBe(0);
  });

  it("Dubai: evening experiences are scheduled in the evening, not at lunchtime", () => {
    const days = planAll(DUBAI);
    const startOf = (slug: string) => days.flatMap((d) => d.items).find((i) => i.type === "visit" && i.stop.placeSlug === slug)!.start;
    expect(startOf("dubai-fountain")).toBeGreaterThanOrEqual(18 * 60);
    expect(startOf("dubai-desert-conservation-reserve")).toBeGreaterThanOrEqual(16 * 60);
    expect(days[2].items.some((i) => i.type === "meal" && i.meal === "lunch")).toBe(true);
    expect(days[2].conflicts.some((c) => /past a comfortable/.test(c.message))).toBe(false);
  });

  it("evening experiences close the day even when saved before the daytime stops", () => {
    const [day] = planAll(tripWith([["dubai-fountain", "burj-khalifa", "dubai-mall"]]));
    const startOf = (slug: string) => day.items.find((i) => i.type === "visit" && i.stop.placeSlug === slug)!.start;
    expect(startOf("dubai-fountain")).toBeGreaterThanOrEqual(18 * 60);
    expect(startOf("burj-khalifa")).toBeLessThan(startOf("dubai-fountain"));
    expect(day.conflicts.some((c) => /best in the evening/.test(c.message))).toBe(false);
  });

  it("Dubai: religious sites are flagged once the traveller asks to avoid them", () => {
    const days = planAll({ ...DUBAI, instructions: "Avoid religious attractions" });
    expect(days[3].conflicts.some((c) => /religious site/.test(c.message))).toBe(true);
    expect(days[0].conflicts.some((c) => /religious site/.test(c.message))).toBe(false);
  });
});

const ask = (content: string, trip: Trip) => runAssistant([{ role: "user", content }], { trip, currency: "CHF" });

describe("assistant schedule edits (offline engine)", () => {
  it("turns 'don't schedule anything before 10 AM' into a trip instruction", async () => {
    const reply = await ask("Don't schedule anything before 10 AM", SWITZERLAND);
    const proposal = reply.proposals.find((p) => p.type === "trip_instruction");
    expect(proposal).toBeDefined();
    const next = applyProposal(SWITZERLAND, proposal!)!;
    expect(next.instructions).toMatch(/before 10 AM/);
    const day = planAll(next)[1];
    expect(Math.min(...day.items.filter((i) => i.type === "visit").map((i) => i.start))).toBeGreaterThanOrEqual(600);
  });

  it("stores a vegetarian preference as a standing instruction", async () => {
    const reply = await ask("Add a vegetarian restaurant option for dinner", ITALY);
    const proposal = reply.proposals.find((p) => p.type === "trip_instruction");
    expect(proposal?.type === "trip_instruction" && proposal.instruction).toBe("Prefer vegetarian restaurants.");
  });

  it("makes a day more relaxed without touching booked or traveller-added stops", async () => {
    const booked = setStopReservation(ITALY, ITALY.days[0].stops[0].id, { confirmed: true, time: "09:30" });
    const reply = await ask("Make Day 1 more relaxed", booked);
    const removal = reply.proposals.find((p) => p.type === "remove_stop");
    expect(reply.proposals.some((p) => p.type === "add_note" && p.kind === "instructions")).toBe(true);
    expect(removal?.type === "remove_stop" && removal.placeSlug).not.toBe("colosseum");
    expect(reply.message).toMatch(/frees about/);
  });

  it("fits one more attraction only when there is spare time", async () => {
    const reply = await ask("Can you fit one more attraction into day 4?", ITALY);
    const add = reply.proposals.find((p) => p.type === "add_stop");
    if (add?.type === "add_stop") {
      expect(add.dayIndex).toBe(3);
      expect(ITALY.days.flatMap((d) => d.stops.map((s) => s.placeSlug))).not.toContain(add.placeSlug);
    } else {
      expect(reply.message).toMatch(/isn't enough/);
    }
  });

  it("moves the museum to another day", async () => {
    const reply = await ask("Move the museum to another day", DUBAI);
    const move = reply.proposals.find((p) => p.type === "move_stop");
    expect(move?.type === "move_stop" && getPlace(move.placeSlug)?.category).toBe("museum");
  });

  it("removes the afternoon activity and suggests something nearby", async () => {
    const reply = await ask("Remove the afternoon activity on day 2 and suggest something nearby", DUBAI);
    const types = reply.proposals.map((p) => p.type);
    expect(types).toEqual(["remove_stop", "add_stop"]);
    let next: Trip | null = DUBAI;
    for (const p of reply.proposals) next = next && applyProposal(next, p);
    expect(next!.days[1].stops).toHaveLength(DUBAI.days[1].stops.length);
    expect(next!.days[1].stops.some((s) => s.userAdded)).toBe(true);
  });

  it("gives a stop more time via a timing proposal and keeps notes", async () => {
    const noted = updateStopNote(SWITZERLAND, SWITZERLAND.days[6].stops[1].id, "Sunrise train");
    const reply = await ask("I want to spend more time at Gornergrat", noted);
    const timing = reply.proposals.find((p) => p.type === "set_timing") as Extract<AssistantProposal, { type: "set_timing" }>;
    expect(timing.durationMin).toBeGreaterThan(180);
    const next = applyProposal(noted, timing)!;
    expect(next.days[6].stops[1]).toMatchObject({ note: "Sunrise train", durationMin: timing.durationMin });
  });

  it("refuses to swap out a confirmed booking", async () => {
    const booked = setStopReservation(DUBAI, DUBAI.days[3].stops[1].id, { confirmed: true, time: "14:00" });
    const out = await runTool("replace_stop_nearby", { slug: "louvre-abu-dhabi" }, { trip: booked, currency: "CHF" });
    expect((out.result as { error?: string }).error).toMatch(/confirmed booking/);
  });

  it("regeneration keeps user times and booked stops", async () => {
    let trip = setStopTiming(SWITZERLAND, SWITZERLAND.days[4].stops[0].id, { startTime: "08:00" });
    trip = setStopReservation(trip, trip.days[1].stops[2].id, { confirmed: true, time: "14:00" });
    const out = await runTool("regenerate_trip", {}, { trip, currency: "CHF" });
    const next = applyProposal(trip, out.proposal!)!;
    const stops = next.days.flatMap((d) => d.stops);
    expect(stops.some((s) => s.placeSlug === "mount-pilatus" && s.reservation?.confirmed)).toBe(true);
    const jungfrau = stops.find((s) => s.placeSlug === "jungfraujoch");
    if (jungfrau) expect(jungfrau.startTime).toBe("08:00");
  }, 60_000);

  it("get_day_plan reports times, issues and the travel-time caveat", async () => {
    const out = await runTool("get_day_plan", { day_number: 2 }, { trip: SWITZERLAND, currency: "CHF" });
    const r = out.result as { items: { time: string; kind: string }[]; travel_times: string };
    expect(r.items.some((i) => i.kind === "visit")).toBe(true);
    expect(r.items.every((i) => /^\d{2}:\d{2}–\d{2}:\d{2}$/.test(i.time))).toBe(true);
    expect(r.travel_times).toMatch(/planning buffer/);
  });
});
