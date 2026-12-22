import { addStop, createTrip } from "./operations";
import type { Trip } from "./types";

/** The showcase itinerary from the product brief. */
export function buildSwitzerland2027(): Trip {
  const plan = [
    ["zurich"],
    ["lucerne", "chapel-bridge"],
    ["interlaken", "harder-kulm"],
    ["lauterbrunnen", "staubbach-falls"],
    ["grindelwald"],
    ["zermatt", "gornergrat"],
  ];
  let trip = createTrip({
    name: "Switzerland 2027",
    startDate: "2027-06-14",
    travelers: 2,
    defaultMode: "transit",
    dayCount: plan.length,
  });
  plan.forEach((slugs, i) => {
    for (const slug of slugs) trip = addStop(trip, slug, trip.days[i].id);
  });
  return { ...trip, notes: "Six days by train through the Swiss Alps." };
}
