import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogs } from "@/data/catalog";

describe("world outline file", () => {
  const world = JSON.parse(readFileSync("public/data/world-countries.geojson", "utf8")) as {
    features: { properties: { code: string; name: string }; geometry: { type: string } }[];
  };

  it("covers the whole world with ISO codes and names", () => {
    expect(world.features.length).toBeGreaterThan(170);
    for (const f of world.features) {
      expect(f.properties.code).toMatch(/^[A-Z]{2}$/);
      expect(f.properties.name.length).toBeGreaterThan(0);
    }
    const codes = world.features.map((f) => f.properties.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("includes every live country, including small islands", () => {
    const codes = new Set(world.features.map((f) => f.properties.code));
    for (const code of Object.keys(catalogs)) expect(codes.has(code), code).toBe(true);
  });
});
