"use client";

import { useEffect, useState } from "react";
import { parseWorldCountries, type WorldCountry, type WorldCountryCollection } from "./pick-country";

let cached: Promise<WorldCountry[]> | null = null;

export function useWorldCountries(): WorldCountry[] | null {
  const [countries, setCountries] = useState<WorldCountry[] | null>(null);
  useEffect(() => {
    cached ??= fetch("/data/world-countries.geojson")
      .then((r) => r.json() as Promise<WorldCountryCollection>)
      .then(parseWorldCountries);
    let alive = true;
    cached.then((c) => alive && setCountries(c)).catch(() => (cached = null));
    return () => {
      alive = false;
    };
  }, []);
  return countries;
}
