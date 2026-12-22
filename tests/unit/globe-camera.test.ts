import { describe, expect, it } from "vitest";
import { mapStartView } from "@/lib/maps/globe-camera";

describe("map start view", () => {
  it("opens Globe already zoomed out far enough to see the sphere", () => {
    expect(mapStartView("globe")).toEqual({
      center: [11.5, 50.2],
      zoom: 1.6,
      minZoom: 0.8,
    });
  });

  it("keeps the Europe camera for flat map modes", () => {
    expect(mapStartView("classic")).toEqual({
      center: [11.5, 50.2],
      zoom: 3.55,
      minZoom: 1,
    });
    expect(mapStartView("terrain").zoom).toBe(3.55);
    expect(mapStartView("illustrated").minZoom).toBe(1);
    expect(mapStartView("cartoon").zoom).toBe(3.55);
  });
});
