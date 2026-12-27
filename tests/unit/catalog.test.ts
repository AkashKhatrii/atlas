import { describe, expect, it } from "vitest";
import { CITY_COSTS, COUNTRY_COSTS } from "@/data/catalog/country-costs";
import { catalogs } from "@/data/catalog";
import generatedCountries from "@/data/generated/countries.generated.json";
import generatedPlaces from "@/data/generated/places.generated.json";
import { getCountry, listPlaces, searchPlaces } from "@/features/destinations/catalog";
import type { PlaceFacts } from "@/types/domain";

const generated = generatedPlaces as Record<string, { facts: PlaceFacts }>;
const bboxes = new Map((generatedCountries as { code: string; bbox: number[] }[]).map((c) => [c.code, c.bbox]));
const entries = Object.entries(catalogs).flatMap(([code, { entries }]) => entries.map((entry) => ({ code, entry })));

describe("curated catalogue", () => {
  it("uses globally unique slugs", () => {
    const slugs = entries.map(({ entry }) => entry.slug);
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([]);
  });

  it.each(Object.keys(catalogs))("%s: every entry has imported coordinates inside the country's bounds", (code) => {
    const bbox = bboxes.get(code);
    expect(bbox, `no bounds for ${code}`).toBeDefined();
    const [w, s, e, n] = bbox!;
    const outside = catalogs[code].entries
      .map((entry) => ({ slug: entry.slug, c: generated[entry.slug]?.facts.coordinates }))
      .filter(({ c }) => !c || c.lng < w || c.lng > e || c.lat < s || c.lat > n)
      .map(({ slug, c }) => `${slug} ${c ? `${c.lat},${c.lng}` : "(not imported)"}`);
    expect(outside).toEqual([]);
  });

  it("links attractions to a destination in the same country", () => {
    const bad = Object.entries(catalogs).flatMap(([, { entries: list }]) => {
      const bySlug = new Map(list.map((e) => [e.slug, e]));
      return list.filter((e) => e.parentSlug && bySlug.get(e.parentSlug)?.kind !== "destination").map((e) => e.slug);
    });
    expect(bad).toEqual([]);
  });

  it("gives no unsourced prices, fares or timetable stops outside Switzerland", () => {
    const priced = entries
      .filter(({ code }) => code !== "CH")
      .filter(({ entry }) => {
        if (entry.costs || entry.transitStop) return true;
        return entry.admission.some((price) => price.amount > 0 && !price.sourceUrl);
      })
      .map(({ entry }) => entry.slug);
    expect(priced).toEqual([]);
  });

  it("cites a published source URL and date for every country and city cost baseline", () => {
    for (const [code, baseline] of [...Object.entries(COUNTRY_COSTS), ...Object.entries(CITY_COSTS)]) {
      expect(baseline.lodging, `${code} lodging`).toBeGreaterThan(0);
      expect(baseline.food, `${code} food`).toBeGreaterThan(0);
      expect(baseline.source.length, `${code} source`).toBeGreaterThan(0);
      expect(baseline.sourceUrl, `${code} sourceUrl`).toMatch(/^https:\/\//);
      expect(baseline.asOf, `${code} asOf`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("uses exact Wikipedia article titles (no redirects) outside Switzerland", () => {
    const redirected = entries
      .filter(({ code }) => code !== "CH")
      .filter(({ entry }) => {
        const url = generated[entry.slug]?.facts.wikipediaUrl;
        return !url || decodeURIComponent(url.split("/wiki/")[1]).replace(/_/g, " ") !== entry.wikiTitle;
      })
      .map(({ entry }) => entry.slug);
    expect(redirected).toEqual([]);
  });

  it("makes every catalogued country live, framed by its places", () => {
    // Discovered (open-data) places are listed too; the curated count is the editorial catalogue alone.
    expect(listPlaces().filter((p) => p.sourceReliability !== "open-data")).toHaveLength(entries.length);
    for (const code of Object.keys(catalogs)) expect(getCountry(code)?.status, code).toBe("live");
    expect(getCountry("CH")).toMatchObject({ currency: "CHF", zoom: 7.2 });
    expect(getCountry("GB")?.currency).toBe("GBP");
    expect(getCountry("FR")?.currency).toBe("EUR");
    // Portugal's bounds include the Azores; its zoom frames the mainland places instead.
    expect(getCountry("PT")!.zoom).toBeGreaterThan(5.5);
    expect(getCountry("BE")?.status).toBe("coming-soon");
  });

  it("finds places across countries by name, ignoring generic words", () => {
    expect(searchPlaces({ q: "Lake Como" }).map((p) => p.slug)).toContain("lake-como");
    expect(searchPlaces({ q: "Neuschwanstein" })[0]?.slug).toBe("neuschwanstein-castle");
    expect(searchPlaces({ q: "Mount Zugspitze" })[0]?.slug).toBe("zugspitze");
    expect(searchPlaces({ q: "Lisbon", country: "PT" })[0]?.slug).toBe("lisbon");
  });
});
