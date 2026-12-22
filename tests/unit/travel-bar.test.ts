import { describe, expect, it } from "vitest";
import { matchCountries } from "@/components/explore/travel-bar";
import type { Country } from "@/types/domain";

const country = (code: string, name: string, status: Country["status"] = "coming-soon"): Country => ({
  code,
  name,
  slug: name.toLowerCase(),
  currency: "EUR",
  status,
  center: { lng: 0, lat: 0 },
  bbox: [0, 0, 1, 1],
  zoom: 5,
});

const COUNTRIES = [
  country("SE", "Sweden"),
  country("CH", "Switzerland", "live"),
  country("GB", "United Kingdom"),
  country("BA", "Bosnia and Herzegovina"),
  country("AT", "Austria"),
];

describe("travel bar country matching", () => {
  it("suggests countries by the start of their name, curated ones first", () => {
    expect(matchCountries(COUNTRIES, "sw").map((c) => c.code)).toEqual(["CH", "SE"]);
    expect(matchCountries(COUNTRIES, "Switz").map((c) => c.code)).toEqual(["CH"]);
  });

  it("matches later words, accents and ISO codes, and ignores empty input", () => {
    expect(matchCountries(COUNTRIES, "kingdom").map((c) => c.code)).toEqual(["GB"]);
    expect(matchCountries(COUNTRIES, "herz").map((c) => c.code)).toEqual(["BA"]);
    expect(matchCountries(COUNTRIES, "at").map((c) => c.code)).toContain("AT");
    expect(matchCountries(COUNTRIES, "   ")).toEqual([]);
  });
});
