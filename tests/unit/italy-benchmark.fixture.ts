import type { ProposedDay, ProposedRoute } from "@/features/ai/planner/types";
/** The traveller's brief: Rome 3 nights, Florence 3, Venice 2, a Pisa day trip; arrival and departure times unknown. */
export const ROUTE: ProposedRoute = {
  bases: [
    { baseSlug: "rome", nights: 3, regionName: "Rome", why: "Ancient Rome and the Vatican" },
    { baseSlug: "florence", nights: 3, regionName: "Tuscany", why: "Renaissance art; Pisa as a day trip" },
    { baseSlug: "venice", nights: 2, regionName: "Veneto", why: "Canals and San Marco" },
  ],
  excluded: [],
  routeRationale: "Rome, Florence and Venice by high-speed train.",
  challenges: [],
};

export const stops = (...slugs: string[]) => slugs.map((slug) => ({ slug, why: "AI pick" }));

/**
 * An AI draft with the problems from the original review: an overloaded arrival day, the Vatican
 * Museums planned twice with the Sistine Chapel as a separate stop, the Colosseum repeated, a full
 * museum day on the Rome→Florence transfer, the Duomo on a Sunday, wrong stays, and a heavy departure day.
 */
export const BEFORE: ProposedDay[] = [
  { dayIndex: 0, baseSlug: "rome", staySlug: "rome", summary: "Arrive and see everything", stops: stops("colosseum", "roman-forum", "pantheon-rome", "trevi-fountain", "vatican-museums") },
  { dayIndex: 1, baseSlug: "rome", staySlug: "rome", summary: "Vatican day", stops: stops("vatican-museums", "sistine-chapel", "st-peters-basilica", "castel-sant-angelo") },
  { dayIndex: 2, baseSlug: "rome", staySlug: "florence", summary: "More Rome", stops: stops("colosseum", "borghese-gallery", "trastevere", "appian-way") },
  { dayIndex: 3, baseSlug: "florence", staySlug: "florence", summary: "Train and museums", stops: stops("uffizi", "galleria-dell-accademia", "florence-cathedral", "piazzale-michelangelo", "palazzo-pitti") },
  { dayIndex: 4, baseSlug: "florence", staySlug: "florence", summary: "Florence", stops: stops("florence-cathedral", "ponte-vecchio", "boboli-gardens") },
  { dayIndex: 5, baseSlug: "pisa", staySlug: "florence", summary: "Pisa", stops: stops("pisa", "leaning-tower-of-pisa", "piazza-dei-miracoli") },
  { dayIndex: 6, baseSlug: "venice", staySlug: "venice", summary: "Sunday to Venice", stops: stops("florence-cathedral", "doges-palace", "st-marks-basilica") },
  { dayIndex: 7, baseSlug: "venice", staySlug: "venice", summary: "Islands", stops: stops("gallerie-dell-accademia", "burano", "rialto-bridge") },
  { dayIndex: 8, baseSlug: "venice", staySlug: null, summary: "Last day", stops: stops("doges-palace", "grand-canal-venice", "gallerie-dell-accademia") },
];

export const INPUT = { countries: ["IT"], days: 9, startDate: "2027-05-10", travelers: 2, mode: "transit" as const, pace: "balanced" as const, interests: [] };

