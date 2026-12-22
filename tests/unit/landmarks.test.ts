import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { SymbolLayerSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { COUNTRY_LANDMARKS, landmarkIcon } from "@/lib/maps/landmarks";
import { buildAtlasStyle, type MapMode } from "@/lib/maps/style";
import { getMapProvider } from "@/lib/providers/maps";

const DIR = join(process.cwd(), "public/landmarks");

describe("country landmark stickers", () => {
  it("has artwork for every listed country, and nothing unlisted", () => {
    const codes = Object.keys(COUNTRY_LANDMARKS);
    for (const code of codes) expect(existsSync(join(DIR, `${code}.webp`)), code).toBe(true);
    const files = readdirSync(DIR).map((f) => f.replace(/\.webp$/, ""));
    expect(files.sort()).toEqual(codes.sort());
  });

  it.each<MapMode>(["classic", "terrain", "illustrated", "cartoon"])("labels countries with their sticker in %s style", (mode) => {
    const layer = buildAtlasStyle(getMapProvider(), mode).layers.find((l) => l.id === "label-country") as SymbolLayerSpecification;
    expect(layer.layout?.["icon-image"]).toEqual(landmarkIcon);
    // A sticker that can't be placed must never take the country name with it.
    expect(layer.layout?.["icon-optional"]).toBe(true);
  });
});
