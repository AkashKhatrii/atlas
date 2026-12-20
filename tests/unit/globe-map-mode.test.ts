import { describe, expect, it } from "vitest";
import { atlasMapMode } from "@/lib/maps/style";

describe("atlas map mode", () => {
  it("keeps Globe when the map offers country picking", () => {
    expect(atlasMapMode("globe", true)).toBe("globe");
  });

  it("falls back to Classic when Globe is requested without country picking", () => {
    expect(atlasMapMode("globe", false)).toBe("classic");
  });

  it("leaves other map modes unchanged", () => {
    expect(atlasMapMode("classic", false)).toBe("classic");
    expect(atlasMapMode("terrain", false)).toBe("terrain");
    expect(atlasMapMode("illustrated", true)).toBe("illustrated");
    expect(atlasMapMode("cartoon", false)).toBe("cartoon");
  });
});
