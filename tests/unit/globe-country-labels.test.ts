import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countryLabelPoint, countryLabelPoints } from "@/lib/globe/country-labels";
import { parseWorldCountries, type WorldCountryCollection } from "@/lib/globe/pick-country";

describe("country labels", () => {
  const world = parseWorldCountries(JSON.parse(readFileSync("public/data/world-countries.geojson", "utf8")) as WorldCountryCollection);

  it("anchors France, the United States, and Russia on their main landmass", () => {
    const france = countryLabelPoint(world.find((c) => c.code === "FR")!);
    const unitedStates = countryLabelPoint(world.find((c) => c.code === "US")!);
    const russia = countryLabelPoint(world.find((c) => c.code === "RU")!);
    expect(france.name).toBe("France");
    expect(france.lng).toBeGreaterThan(-5);
    expect(france.lng).toBeLessThan(10);
    expect(france.lat).toBeGreaterThan(42);
    expect(france.lat).toBeLessThan(51);
    expect(unitedStates.lng).toBeLessThan(-70);
    expect(unitedStates.lng).toBeGreaterThan(-130);
    expect(russia.lng).toBeGreaterThan(40);
    expect(russia.lat).toBeGreaterThan(50);
  });

  it("keeps live small countries and names Sri Lanka", () => {
    const labels = countryLabelPoints(world, new Set(["LK", "MV"]));
    expect(labels.find((l) => l.code === "LK")?.name).toBe("Sri Lanka");
    expect(labels.find((l) => l.code === "MV")?.name).toBe("Maldives");
  });
});
