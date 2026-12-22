import { describe, expect, it } from "vitest";
import { MAP_BOOT_ATTR, MAP_BOOT_SCRIPT, mapBootMode } from "@/lib/maps/map-boot";

describe("map boot", () => {
  it("reads a saved Globe preference for the first Explore paint", () => {
    const raw = JSON.stringify({ state: { mapMode: "globe", terrain3d: false, continent: "asia" }, version: 1 });
    expect(mapBootMode(raw)).toBe("globe");
  });

  it("keeps Classic when nothing is saved", () => {
    expect(mapBootMode(null)).toBe("classic");
  });

  it("exposes a blocking script that stamps the saved mode before paint", () => {
    expect(MAP_BOOT_ATTR).toBe("data-atlas-map");
    expect(MAP_BOOT_SCRIPT).toContain("atlas.map.v1");
    expect(MAP_BOOT_SCRIPT).toContain(MAP_BOOT_ATTR);
    expect(MAP_BOOT_SCRIPT).toContain("globe");
  });
});
