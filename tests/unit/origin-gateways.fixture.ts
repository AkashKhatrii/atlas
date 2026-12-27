import type { FlightRouteData } from "@/features/planning/flight-routes";

export const flightFixture: FlightRouteData = {
  source: "WhatFliesWhere",
  sourceUrl: "https://whatflieswhere.com/data/routes",
  license: "CC BY 4.0",
  asOf: "2026-12-24",
  airports: [
    { iata: "BOM", city: "Mumbai", countryCode: "IN" },
    { iata: "DEL", city: "New Delhi", countryCode: "IN" },
    { iata: "BLR", city: "Bengaluru", countryCode: "IN" },
    { iata: "ZRH", city: "Zurich", countryCode: "CH" },
    { iata: "GVA", city: "Geneva", countryCode: "CH" },
    { iata: "AAA", city: "Alpha", countryCode: "ZZ" },
  ],
  routes: ["BOM>ZRH", "ZRH>BOM", "DEL>ZRH", "ZRH>DEL", "BLR>ZRH", "ZRH>BLR", "AAA>ZRH", "GVA>AAA"],
};