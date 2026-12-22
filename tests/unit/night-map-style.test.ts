import { describe, expect, it } from "vitest";
import { buildAtlasStyle, CARTOON_COLORS, ILLUSTRATED_COLORS, MAP_COLORS, NIGHT_COLORS } from "@/lib/maps/style";
import { getMapProvider } from "@/lib/providers/maps";

function background(mode: Parameters<typeof buildAtlasStyle>[1], dark: boolean) {
  const layer = buildAtlasStyle(getMapProvider(), mode, dark).layers.find((l) => l.id === "background");
  return (layer?.paint as Record<string, unknown>)["background-color"];
}

describe("night map palette", () => {
  it("switches Classic and Terrain to the night palette in dark mode", () => {
    expect(background("classic", true)).toBe(NIGHT_COLORS.land);
    expect(background("terrain", true)).toBe(NIGHT_COLORS.landLow);
    expect(background("classic", false)).toBe(MAP_COLORS.land);
  });

  it("keeps the Illustrated and Cartoon artwork unchanged in dark mode", () => {
    expect(background("illustrated", true)).toBe(ILLUSTRATED_COLORS.land);
    expect(background("cartoon", true)).toBe(CARTOON_COLORS.land);
  });
});
