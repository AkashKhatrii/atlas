import type { CountryCardData } from "./types";

export function countryCardFromLists(
  code: string,
  fallbackName: string,
  countries: { code: string; name: string; status: "live" | "coming-soon"; placeCount: number }[],
  places: { countryCode: string; popularity: number; name: string; media: { thumbUrl: string }[] }[],
): CountryCardData {
  const upper = code.toUpperCase();
  const country = countries.find((c) => c.code === upper);
  if (!country || country.status !== "live") {
    return { code: upper, name: country?.name ?? fallbackName, live: false, placeCount: 0, cover: null };
  }
  const coverPlace = places
    .filter((p) => p.countryCode === upper)
    .sort((a, b) => b.popularity - a.popularity)
    .find((p) => p.media[0]);
  return {
    code: upper,
    name: country.name,
    live: true,
    placeCount: country.placeCount,
    cover: coverPlace ? { url: coverPlace.media[0].thumbUrl, alt: coverPlace.name } : null,
  };
}
