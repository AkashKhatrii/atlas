import { describe, expect, it } from "vitest";
import { getPlace } from "@/features/destinations/catalog";
import { isAlpine, isWeatherSensitive } from "@/features/planning/metadata";
import { estimateTravel } from "@/features/planning/travel";

// Typical door-to-door public transport times in minutes, rounded from published timetables.
const JOURNEYS: [string, string, number][] = [
  ["zurich", "lucerne", 50],
  ["bern", "interlaken", 55],
  ["interlaken", "zermatt", 140],
  ["interlaken", "lauterbrunnen", 25],
  ["lauterbrunnen", "murren", 30],
  ["rome", "florence", 95],
  ["florence", "pisa", 60],
  ["zurich", "milan", 200],
  ["lisbon", "sintra", 45],
  ["dubai", "abu-dhabi", 120],
  ["dubai", "dubai-marina", 40],
  ["bangkok", "ayutthaya", 110],
  ["chiang-mai", "chiang-rai", 190],
  ["colombo", "kandy", 180],
  ["kandy", "nuwara-eliya", 180],
];

const place = (slug: string) => {
  const found = getPlace(slug);
  if (!found) throw new Error(`Missing ${slug}`);
  return found;
};

describe("travel estimates stay close to real journey times", () => {
  for (const [from, to, real] of JOURNEYS) {
    it(`${from} → ${to}`, () => {
      const estimate = estimateTravel(place(from), place(to), "transit").durationMin;
      expect(estimate / real).toBeGreaterThan(0.6);
      expect(estimate / real).toBeLessThan(1.5);
    });
  }

  it("treats taxi-only places as a road transfer on a public-transport trip", () => {
    const desert = estimateTravel(place("dubai"), place("dubai-desert-conservation-reserve"), "transit");
    const back = estimateTravel(place("dubai-desert-conservation-reserve"), place("dubai"), "transit");
    expect(desert.durationMin).toBeLessThan(90);
    expect(back.durationMin).toBe(desert.durationMin);
    expect(desert.notes.join(" ")).toMatch(/taxi, car or tour/);
  });
});

describe("summits versus city viewpoints", () => {
  it("only treats real summits as alpine", () => {
    for (const slug of ["jungfraujoch", "gornergrat", "aiguille-du-midi", "harder-kulm"]) expect(isAlpine(place(slug))).toBe(true);
    for (const slug of ["burj-khalifa", "dubai-fountain", "dubai-marina", "st-marks-campanile", "wiener-riesenrad"]) {
      expect(isAlpine(place(slug))).toBe(false);
      expect(isWeatherSensitive(place(slug))).toBe(false);
    }
  });

  it("handles slim place summaries without getting-there notes", () => {
    const { slug, name, category, kind, coordinates } = place("burj-khalifa");
    const summary = { slug, name, category, kind, coordinates } as unknown as Parameters<typeof isAlpine>[0];
    expect(() => isAlpine(summary)).not.toThrow();
    expect(isAlpine(summary)).toBe(false);
  });

  it("does not add mountain access time to a city tower", () => {
    const tower = estimateTravel(place("dubai"), place("burj-khalifa"), "transit");
    expect(tower.notes.join(" ")).not.toMatch(/Mountain access/);
  });
});
