import { describe, expect, it } from "vitest";
import { getPlace, listPlaces } from "@/features/destinations/catalog";
import { buildDayTimeline } from "@/features/itineraries/timeline";
import { interpretRequest } from "@/features/planning/interpret";
import { planTrip } from "@/features/planning/engine";
import { scheduleDay } from "@/features/planning/schedule";
import { createTravelLookup } from "@/features/planning/travel";
import { addDays, earliestFit, hoursOn, weeklyClosures, weekdayOf, type RecordedHours } from "@/lib/opening-hours";
import { tripWith } from "./fixtures";

/** Monday to Sunday, 10:00–18:00 every day in January to June; closed Mondays from July. */
const schedule: RecordedHours = {
  label: "test",
  schedule: [
    { months: [1, 2, 3, 4, 5, 6], week: Array.from({ length: 7 }, () => [[600, 1080] as [number, number]]) },
    { months: [7, 8, 9, 10, 11, 12], week: [[], ...Array.from({ length: 6 }, () => [[600, 1080] as [number, number]])] },
  ],
};

describe("recorded opening hours", () => {
  it("maps dates to weekdays", () => {
    expect(weekdayOf("2027-06-14")).toBe(0);
    expect(weekdayOf("2027-06-20")).toBe(6);
    expect(addDays("2027-06-30", 2)).toBe("2027-07-02");
  });

  it("returns the day's ranges, or closed, for a dated day", () => {
    expect(hoursOn(schedule, "2027-03-15")).toEqual({ status: "open", ranges: [[600, 1080]], dated: true });
    expect(hoursOn(schedule, "2027-07-05")).toEqual({ status: "closed" });
  });

  it("uses the widest daily window when the date is unknown", () => {
    expect(hoursOn(schedule, null)).toEqual({ status: "open", ranges: [[600, 1080]], dated: false });
    expect(hoursOn(undefined, "2027-03-15")).toBeNull();
  });

  it("finds the earliest start that fits a visit inside opening time", () => {
    const day = hoursOn(schedule, "2027-03-15")!;
    expect(earliestFit(day, 500, 60)?.start).toBe(600);
    expect(earliestFit(day, 1020, 60)?.start).toBe(1020);
    // A 60-minute visit starting at 17:30 would run past the 18:00 close.
    expect(earliestFit(day, 1050, 60)).toBeNull();
    expect(earliestFit({ status: "closed" }, 600, 60)).toBeNull();
  });

  it("lists weekdays that are closed in every month", () => {
    expect(weeklyClosures(schedule)).toEqual([]);
    expect(weeklyClosures({ label: "x", schedule: [{ months: [1], week: [[], [[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]], [[600, 1080]]] }] })).toEqual(["Monday"]);
  });

  it("gives Kunsthaus Zurich its Monday closure from the imported schedule", () => {
    const hours = getPlace("kunsthaus-zurich")?.openingHours;
    expect(hoursOn(hours, "2027-06-14")).toEqual({ status: "closed" });
    expect(hoursOn(hours, "2027-06-15")?.status).toBe("open");
  });
});

describe("planning around opening hours", () => {
  it("does not plan a stop on a day it is closed", () => {
    const request = interpretRequest(
      { countries: ["CH"], days: 1, startDate: "2027-06-14", travelers: 2, mode: "transit", pace: "packed", interests: [], arrivalPlace: "zurich", walkingTolerance: "moderate", stayStyle: "few-bases", budget: "mid", bookingCount: 0 } as never,
      listPlaces(),
    );
    const travel = createTravelLookup();
    const monday = scheduleDay([getPlace("kunsthaus-zurich")!], getPlace("zurich")!, null, request, travel, 0, 0);
    expect(monday.outsideHours.map((p) => p.slug)).toEqual(["kunsthaus-zurich"]);
    expect(monday.feasible).toBe(false);
  });

  it("keeps every stop of a default Swiss plan inside its recorded hours", () => {
    const answers = {
      countries: ["CH"],
      days: 8,
      startDate: "2027-06-14",
      travelers: 2,
      mode: "transit" as const,
      pace: "packed" as const,
      interests: [] as [],
      arrivalPlace: "zurich",
      walkingTolerance: "moderate" as const,
      stayStyle: "few-bases" as const,
      budget: "mid" as const,
      bookingCount: 0,
    };
    const places = listPlaces();
    const names = { CH: "Switzerland" };
    const plan = planTrip(answers as never, places, names);
    const request = interpretRequest(answers as never, places);
    const travel = createTravelLookup();
    for (const day of plan.plan.days) {
      const scheduled = scheduleDay(day.stops, day.base, day.stay, request, travel, day.dayIndex, 0);
      expect(scheduled.outsideHours.map((p) => p.slug), `day ${day.dayIndex + 1}`).toEqual([]);
    }
  });
});

describe("timeline and recorded hours", () => {
  it("shows a closed-day warning and no time for a stop on its closed weekday", () => {
    const trip = tripWith([["kunsthaus-zurich"]]);
    const timeline = buildDayTimeline({
      trip,
      dayIndex: 0,
      place: (slug) => getPlace(slug),
      legs: [],
      stays: [],
      date: "2027-06-14",
    });
    expect(timeline.conflicts.some((c) => c.id.startsWith("hours-") && /closed on Mondays/.test(c.message))).toBe(true);
  });

  it("waits for opening on a dated day that opens late", () => {
    const base = tripWith([["kunsthaus-zurich"]]);
    const overridden = { ...getPlace("kunsthaus-zurich")!, openingHours: schedule };
    const timeline = buildDayTimeline({
      trip: base,
      dayIndex: 0,
      place: (slug) => (slug === "kunsthaus-zurich" ? overridden : getPlace(slug)),
      legs: [],
      stays: [],
      date: "2027-03-15",
    });
    const visit = timeline.items.find((i) => i.type === "visit");
    expect(visit?.start).toBe(600);
  });
});
