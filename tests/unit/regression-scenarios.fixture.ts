import type { ProposedDay, ProposedRoute } from "@/features/ai/planner/types";

const stops = (...slugs: string[]) => slugs.map((slug) => ({ slug, why: "AI pick" }));

/** Switzerland, 8 days, Zurich to Zurich, 2 travellers, arrival and departure times unknown. */
export const SWISS_INPUT = {
  countries: ["CH"],
  days: 8,
  startDate: null,
  travelers: 2,
  mode: "transit" as const,
  pace: "balanced" as const,
  interests: [],
  arrivalPlace: "zurich",
  departurePlace: "zurich",
  firstVisit: true,
};

/** A route a live model produced: three regions, with Zermatt between Lucerne and the Jungfrau region. */
export const SWISS_ROUTE: ProposedRoute = {
  bases: [
    { baseSlug: "lucerne", nights: 2, regionName: "Central Switzerland", why: "Lake and Pilatus" },
    { baseSlug: "zermatt", nights: 2, regionName: "Valais", why: "Matterhorn" },
    { baseSlug: "lauterbrunnen", nights: 3, regionName: "Bernese Oberland", why: "Jungfrau region" },
  ],
  excluded: [],
  routeRationale: "Lucerne, Zermatt and the Jungfrau region.",
  challenges: [],
};

/** The same model's days: Matterhorn beside Gornergrat, and a lake plus Schilthorn on one day. */
export const SWISS_DAYS: ProposedDay[] = [
  { dayIndex: 0, baseSlug: "lucerne", staySlug: "lucerne", summary: "Arrive", stops: stops("chapel-bridge", "lion-monument") },
  { dayIndex: 1, baseSlug: "lucerne", staySlug: "lucerne", summary: "Lake and Pilatus", stops: stops("lake-lucerne", "mount-pilatus") },
  { dayIndex: 2, baseSlug: "zermatt", staySlug: "zermatt", summary: "To Zermatt", stops: stops("zermatt") },
  { dayIndex: 3, baseSlug: "zermatt", staySlug: "zermatt", summary: "Gornergrat", stops: stops("gornergrat", "matterhorn") },
  { dayIndex: 4, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "To Lauterbrunnen", stops: stops("staubbach-falls", "trummelbach-falls") },
  { dayIndex: 5, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "Jungfraujoch", stops: stops("wengen", "jungfraujoch") },
  { dayIndex: 6, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "Brienz and Schilthorn", stops: stops("lake-brienz", "schilthorn") },
  { dayIndex: 7, baseSlug: "lauterbrunnen", staySlug: null, summary: "Depart", stops: stops("lauterbrunnen") },
];

/** The classic alternative: Lucerne, then the Jungfrau region, back to Zurich. */
export const SWISS_COMPACT_ROUTE: ProposedRoute = {
  bases: [
    { baseSlug: "lucerne", nights: 3, regionName: "Central Switzerland", why: "Lake and Pilatus" },
    { baseSlug: "lauterbrunnen", nights: 4, regionName: "Bernese Oberland", why: "Jungfrau region" },
  ],
  excluded: [],
  routeRationale: "Lucerne, then the Jungfrau region.",
  challenges: [],
};

export const SWISS_COMPACT_DAYS: ProposedDay[] = [
  { dayIndex: 0, baseSlug: "lucerne", staySlug: "lucerne", summary: "Arrive", stops: stops("chapel-bridge", "lion-monument") },
  { dayIndex: 1, baseSlug: "lucerne", staySlug: "lucerne", summary: "Lake and Pilatus", stops: stops("lake-lucerne", "mount-pilatus") },
  { dayIndex: 2, baseSlug: "lucerne", staySlug: "lucerne", summary: "Titlis", stops: stops("mount-titlis") },
  { dayIndex: 3, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "To Lauterbrunnen", stops: stops("staubbach-falls", "trummelbach-falls") },
  { dayIndex: 4, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "Jungfraujoch", stops: stops("jungfraujoch") },
  { dayIndex: 5, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "Schilthorn", stops: stops("schilthorn") },
  { dayIndex: 6, baseSlug: "lauterbrunnen", staySlug: "lauterbrunnen", summary: "Lake Brienz", stops: stops("lake-brienz") },
  { dayIndex: 7, baseSlug: "lauterbrunnen", staySlug: null, summary: "Depart", stops: stops("lauterbrunnen") },
];

/**
 * Door-to-door minutes as the live Swiss timetable answered them in the trip view (both directions).
 * Zurich–Lucerne and Lucerne–Lauterbrunnen are typical timetable values for the same routes.
 */
export const SWISS_LIVE_MINUTES: [string, string, number][] = [
  ["zurich", "lucerne", 60],
  ["lucerne", "zermatt", 211],
  ["zermatt", "lauterbrunnen", 179],
  ["lauterbrunnen", "zurich", 164],
  ["lucerne", "lauterbrunnen", 135],
  ["lucerne", "mount-pilatus", 64],
  ["lucerne", "mount-titlis", 75],
  ["zermatt", "gornergrat", 35],
  ["lauterbrunnen", "jungfraujoch", 120],
  ["lauterbrunnen", "schilthorn", 63],
  ["lauterbrunnen", "lake-brienz", 56],
  ["lake-brienz", "schilthorn", 98],
];
