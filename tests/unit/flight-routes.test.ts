import { describe, expect, it } from "vitest";
import { hasNonstop, type FlightRouteData } from "@/features/planning/flight-routes";

const data: FlightRouteData = {
  source: "WhatFliesWhere",
  sourceUrl: "https://whatflieswhere.com/data/routes",
  license: "CC BY 4.0",
  asOf: "2026-12-24",
  airports: [
    { iata: "BOM", city: "Mumbai", countryCode: "IN" },
    { iata: "ZRH", city: "Zurich", countryCode: "CH" },
    { iata: "GVA", city: "Geneva", countryCode: "CH" },
  ],
  routes: ["BOM>ZRH", "ZRH>BOM"],
};

describe("nonstop route list", () => {
  it("finds a listed direction and rejects a missing one", () => {
    expect(hasNonstop("BOM", "ZRH", data)).toBe(true);
    expect(hasNonstop("ZRH", "BOM", data)).toBe(true);
    expect(hasNonstop("BOM", "GVA", data)).toBe(false);
  });
});