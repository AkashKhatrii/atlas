import { describe, expect, it } from "vitest";
import { buildGlobeStyle } from "@/lib/maps/style";

describe("globe style", () => {
  it("uses NASA Blue Marble tiles on a transparent background with a globe projection", () => {
    const style = buildGlobeStyle(false);
    expect(style.projection).toEqual({ type: "globe" });
    const tiles = style.sources["blue-marble"];
    expect(tiles.type === "raster" && tiles.tiles?.[0]).toContain("BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg");
    const bg = style.layers.find((l) => l.id === "background");
    expect(bg?.type === "background" && bg.paint?.["background-opacity"]).toBe(0);
    expect(style.glyphs).toContain("{fontstack}");
  });
});
