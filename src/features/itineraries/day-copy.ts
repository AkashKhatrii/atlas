import type { TripDay } from "./types";

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Day text that still names a place no longer on that day would mislead. */
export function shownDayText(
  text: string | undefined,
  day: TripDay,
  places: Iterable<{ slug: string; name: string }>,
  nameOf: (slug: string) => string | undefined,
): string | undefined {
  if (!text) return text;
  const onDay = new Set([day.stay, ...day.stops.map((stop) => stop.placeSlug)].filter((slug): slug is string => Boolean(slug)));
  const folded = fold(text);
  const stale = [...places].some((place) => !onDay.has(place.slug) && fold(place.name).length >= 4 && folded.includes(fold(place.name)));
  if (!stale) return text;
  const names = day.stops.map((stop) => nameOf(stop.placeSlug)).filter((name): name is string => Boolean(name));
  const base = (day.stay && nameOf(day.stay)) || names[0] || "Day";
  return `${base}: ${names.join(", ") || "free day"}.`;
}
