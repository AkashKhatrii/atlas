import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lngLatToSphere } from "@/lib/globe/outline-lines";
import { parseWorldCountries, pickCountry, spherePointToLngLat, type WorldCountryCollection } from "@/lib/globe/pick-country";

const world = parseWorldCountries(JSON.parse(readFileSync("public/data/world-countries.geojson", "utf8")) as WorldCountryCollection);

describe("pickCountry", () => {
  it.each([
    [2.3522, 48.8566, "FR"],
    [79.8606, 6.9267, "LK"],
    [73.5089, 4.1755, "MV"],
    [55.4544, -4.6236, "SC"],
    [57.4989, -20.1619, "MU"],
    [179.5, -16.8, "FJ"],
    [-179.9, -16.8, "FJ"],
  ])("finds the country at %s, %s", (lng, lat, code) => {
    expect(pickCountry(world, lng, lat)?.code).toBe(code);
  });

  it("returns null in the open ocean", () => {
    expect(pickCountry(world, -30, 0)).toBeNull();
  });

  it("returns null in the ocean beside the antimeridian", () => {
    expect(pickCountry(world, -179.5, -16.8)).toBeNull();
  });

  it("finds both sides of a ring that jumps from 179 to -179", () => {
    const crossing: WorldCountryCollection = {
      type: "FeatureCollection",
      features: [
        {
          properties: { code: "XX", name: "Crossing" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [179, -17],
                [179, -16],
                [-179, -16],
                [-179, -17],
                [179, -17],
              ],
            ],
          },
        },
      ],
    };
    const countries = parseWorldCountries(crossing);
    expect(pickCountry(countries, 179.5, -16.5)?.code).toBe("XX");
    expect(pickCountry(countries, -179.5, -16.5)?.code).toBe("XX");
  });
});

describe("spherePointToLngLat", () => {
  it("maps the sphere's axes to longitude and latitude", () => {
    expect(spherePointToLngLat(0, 1, 0).lat).toBeCloseTo(90);
    expect(spherePointToLngLat(0, -1, 0).lat).toBeCloseTo(-90);
    const front = spherePointToLngLat(0, 0, 1);
    expect(front.lat).toBeCloseTo(0);
    expect(Math.abs(front.lng)).toBeCloseTo(180);
    expect(spherePointToLngLat(1, 0, 0).lng).toBeCloseTo(-90);
    expect(spherePointToLngLat(-1, 0, 0).lng).toBeCloseTo(90);
  });

  it.each([
    [0, 0],
    [55.45, -4.62],
    [-73.5, 4.17],
  ])("round-trips lng/lat %s, %s through the sphere", (lng, lat) => {
    const [x, y, z] = lngLatToSphere(lng, lat, 1);
    const back = spherePointToLngLat(x, y, z);
    expect(back.lng).toBeCloseTo(lng, 6);
    expect(back.lat).toBeCloseTo(lat, 6);
  });
});
