import { describe, expect, it } from "vitest";
import { buildIcs, icsFileName } from "@/features/itineraries/calendar";
import { updateDayNote, updateTrip } from "@/features/itineraries/operations";
import { tripWith } from "./fixtures";

const names: Record<string, string> = { zurich: "Zürich", "rhine-falls": "Rhine Falls", lucerne: "Lucerne" };
const nameOf = (slug: string) => names[slug] ?? slug;

describe("calendar export", () => {
  it("has one all-day event per day with stops and the night's stay", () => {
    let trip = tripWith([["zurich", "rhine-falls"], ["lucerne"]]);
    trip = updateDayNote(trip, trip.days[0].id, "Pack rain jackets, just in case");
    const ics = buildIcs(trip, nameOf, [{ slug: "zurich", chosen: true }, null], new Date("2027-01-01T10:00:00Z"))!;

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270614");
    expect(ics).toContain("DTEND;VALUE=DATE:20270615");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270615");
    expect(ics).toContain("SUMMARY:Test · Day 1: Zürich\\, Rhine Falls");
    expect(ics).toContain("LOCATION:Zürich");
    expect(ics.replace(/\r\n /g, "")).toContain("Pack rain jackets\\, just in case\\n\\nNight in Zürich");
    expect(ics).toContain("DTSTAMP:20270101T100000Z");
  });

  it("folds long lines at 75 octets", () => {
    const trip = updateTrip(tripWith([["zurich"]]), { name: "A very long trip name ".repeat(6).trim() });
    const ics = buildIcs(trip, nameOf)!;
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("returns nothing for undated trips", () => {
    expect(buildIcs({ ...tripWith([["zurich"]]), startDate: null }, nameOf)).toBeNull();
  });

  it("makes a tidy file name", () => {
    expect(icsFileName(updateTrip(tripWith([["zurich"]]), { name: "Zürich & Alps 2027!" }))).toBe("zurich-alps-2027.ics");
  });
});
