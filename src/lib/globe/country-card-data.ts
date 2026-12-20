import "server-only";
import { getCountry, listPlaces } from "@/features/destinations/catalog";
import type { CountryCardData } from "./types";

export function countryCardData(code: string, fallbackName: string): CountryCardData {
  const upper = code.toUpperCase();
  const country = getCountry(upper);
  const places = listPlaces().filter((p) => p.countryCode === upper);
  if (!country || country.status !== "live" || places.length === 0) {
    return { code: upper, name: country?.name ?? fallbackName, live: false, placeCount: 0, cover: null };
  }
  const coverPlace = [...places].sort((a, b) => b.popularity - a.popularity).find((p) => p.media[0]);
  return {
    code: upper,
    name: country.name,
    live: true,
    placeCount: places.length,
    cover: coverPlace ? { url: coverPlace.media[0].thumbUrl, alt: coverPlace.name } : null,
  };
}
