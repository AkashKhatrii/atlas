import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeBudget } from "@/features/budget/compute";
import { listPlaces } from "@/features/destinations/catalog";
import { classify, isVisitable, searchOpenData } from "@/features/destinations/open-data";
import { isOpenDataSlug, openDataSlug } from "@/features/destinations/summary";
import { getRoute } from "@/features/routing/service";
import type { Place } from "@/types/domain";
import { tripWith } from "./fixtures";

const kyoto: Place = {
  id: "wd-q34600",
  slug: "wd-q34600",
  name: "Kyoto",
  kind: "destination",
  category: "city",
  settlementType: "city",
  countryCode: "JP",
  region: "City in the Kansai region of Japan",
  coordinates: { lat: 35.01167, lng: 135.76833 },
  summary: "",
  highlights: [],
  gettingThere: [],
  tips: [],
  admission: [],
  popularity: 0,
  editorialPriority: 3,
  facts: { wikidataId: "Q34600", coordinates: { lat: 35.01167, lng: 135.76833 } },
  media: [],
  openData: true,
};

describe("open-data places", () => {
  it("addresses places by Wikidata id", () => {
    expect(openDataSlug("Q34600")).toBe("wd-q34600");
    expect(isOpenDataSlug("wd-q34600")).toBe(true);
    expect(isOpenDataSlug("wd-q0")).toBe(false);
    expect(isOpenDataSlug("lucerne")).toBe(false);
  });

  it("classifies by the first keyword in the Wikidata description", () => {
    expect(classify("Village on Lake Geneva, Switzerland")).toMatchObject({
      kind: "destination",
      category: "city",
      settlementType: "village",
    });
    expect(classify("Lake in the Bernese Oberland, Switzerland")).toMatchObject({ kind: "attraction", category: "lake" });
    expect(classify("Observation tower in Kyoto")).toMatchObject({ category: "viewpoint" });
    expect(classify("National park in Croatia")).toMatchObject({ category: "nature" });
    expect(classify("Ski resort in Alberta, Canada")).toMatchObject({ category: "mountain" });
    expect(classify("Capital city of Japan")).toMatchObject({ category: "city", settlementType: "city" });
    expect(classify(undefined)).toEqual({ kind: "attraction", category: "landmark" });
  });

  it("drops events, overview articles and administrative areas", () => {
    expect(isVisitable("Kyoto Tower", "Observation tower in Kyoto")).toBe(true);
    expect(isVisitable("Timeline of Kyoto", undefined)).toBe(false);
    expect(isVisitable("Kyoto Animation arson attack", "2019 mass murder in Kyoto, Japan")).toBe(false);
    expect(isVisitable("Canton of Lucerne", "Canton of Switzerland")).toBe(false);
    expect(isVisitable("Croatia", "Country in Central and Southeastern Europe")).toBe(false);
  });

  describe("search", () => {
    beforeEach(() => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({
            query: {
              pages: [
                // Curated already (Lucerne), so it must be skipped.
                {
                  index: 1,
                  title: "Lucerne",
                  description: "City in Switzerland",
                  pageprops: { wikibase_item: "Q4191" },
                  coordinates: [{ lat: 47.05, lon: 8.31 }],
                },
                {
                  index: 2,
                  title: "Kyoto",
                  description: "City in the Kansai region of Japan",
                  pageprops: { wikibase_item: "Q34600" },
                  coordinates: [{ lat: 35.0117, lon: 135.7683 }],
                },
                // No coordinates: not a place.
                { index: 3, title: "Kyoto Protocol", description: "International treaty", pageprops: { wikibase_item: "Q47359" } },
              ],
            },
          }),
        ),
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    it("doesn't offer a Wikipedia article for a place already in the catalogue (discovered places included)", async () => {
      // Kyoto is in the discovered Japan snapshot, so the live search must not add a second, duplicate "Kyoto".
      const curated = new Set(listPlaces().map((p) => p.facts.wikidataId));
      const results = await searchOpenData("kyoto test", 5, curated);
      expect(results).toEqual([]);
      expect(listPlaces().find((p) => p.facts.wikidataId === "Q34600")).toMatchObject({ name: "Kyoto", sourceReliability: "open-data" });
    });

    it("keeps uncurated articles with coordinates, labelled as open data", async () => {
      // Lucerne (Q4191) is already curated, so only the uncurated Kyoto article should remain.
      const results = await searchOpenData("kyoto test", 5, new Set(["Q4191"]));
      expect(results.map((r) => r.slug)).toEqual(["wd-q34600"]);
      expect(results[0]).toMatchObject({ name: "Kyoto", category: "city", openData: true, coordinates: { lat: 35.0117, lng: 135.7683 } });
    });
  });

  it("doesn't apply the Swiss lodging and food average outside Switzerland", () => {
    const trip = tripWith([["wd-q34600"], ["wd-q34600"]]);
    const budget = computeBudget({ trip, places: new Map([[kyoto.slug, kyoto]]), routes: new Map(), currency: "CHF" });
    expect(budget.categories.accommodation.lines).toHaveLength(0);
    expect(budget.categories.food.lines).toHaveLength(0);
    expect(budget.notes.join(" ")).toMatch(/No accommodation or food guidance for days 1, 2/);
  });

  it("doesn't estimate fares with Swiss rates for legs outside Switzerland", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const point = { slug: kyoto.slug, name: kyoto.name, coordinates: kyoto.coordinates, countryCode: "JP" };
    const nara = { slug: "wd-q169134", name: "Nara", coordinates: { lat: 34.685, lng: 135.805 }, countryCode: "JP" };
    const route = await getRoute({ from: point, to: nara, mode: "transit", date: null });
    expect(route.verification).toBe("demo");
    expect(route.costEstimate).toBeNull();
    expect(route.notes.join(" ")).toMatch(/only has fare guidance for Switzerland/);
    vi.unstubAllGlobals();
  });
});
