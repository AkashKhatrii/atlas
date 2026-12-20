import { describe, expect, it } from "vitest";
import { countryCardData } from "@/lib/globe/country-card-data";
import { countryCardFromLists } from "@/lib/globe/country-card";

describe("countryCardData", () => {
  it("describes a live country with its place count and a cover photo", () => {
    const card = countryCardData("lk", "Sri Lanka");
    expect(card).toMatchObject({ code: "LK", name: "Sri Lanka", live: true, placeCount: 55 });
    expect(card.cover?.url).toMatch(/^https:\/\//);
  });

  it("marks countries without curated places as coming soon", () => {
    expect(countryCardData("BR", "Brazil")).toEqual({ code: "BR", name: "Brazil", live: false, placeCount: 0, cover: null });
  });
});

describe("countryCardFromLists", () => {
  it("builds the same live card from client lists", () => {
    const card = countryCardFromLists(
      "LK",
      "Sri Lanka",
      [{ code: "LK", name: "Sri Lanka", status: "live", placeCount: 55 }],
      [{ countryCode: "LK", popularity: 1, name: "Galle", media: [{ thumbUrl: "https://x/g.jpg" }] }],
    );
    expect(card.live).toBe(true);
    expect(card.placeCount).toBe(55);
    expect(card.cover?.url).toBe("https://x/g.jpg");
  });
});
