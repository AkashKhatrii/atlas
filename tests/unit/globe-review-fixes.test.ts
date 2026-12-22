import { describe, expect, it } from "vitest";
import { landingGlobeWheelZooms } from "@/lib/globe/landing-wheel";
import { mapModeAfterExploreFocus, mapModeAfterSwitchClick } from "@/lib/maps/style";


describe("explore focus leaves Globe", () => {
  it("switches Globe to Classic when a country or place is framed", () => {
    expect(mapModeAfterExploreFocus("globe")).toBe("classic");
  });

  it("leaves other map modes unchanged", () => {
    expect(mapModeAfterExploreFocus("classic")).toBe("classic");
    expect(mapModeAfterExploreFocus("terrain")).toBe("terrain");
    expect(mapModeAfterExploreFocus("illustrated")).toBe("illustrated");
    expect(mapModeAfterExploreFocus("cartoon")).toBe("cartoon");
  });
});

describe("trip map mode switch", () => {
  it("keeps a saved Globe preference when Classic is shown only because Globe is unavailable", () => {
    expect(mapModeAfterSwitchClick("globe", "classic", false)).toBe("globe");
  });

  it("persists a different mode the user actually picks", () => {
    expect(mapModeAfterSwitchClick("globe", "terrain", false)).toBe("terrain");
    expect(mapModeAfterSwitchClick("globe", "illustrated", false)).toBe("illustrated");
    expect(mapModeAfterSwitchClick("classic", "terrain", false)).toBe("terrain");
  });

  it("lets Explore switch between Globe and Classic", () => {
    expect(mapModeAfterSwitchClick("globe", "classic", true)).toBe("classic");
    expect(mapModeAfterSwitchClick("classic", "globe", true)).toBe("globe");
  });
});

describe("landing globe wheel", () => {
  it("lets a normal wheel or trackpad scroll move the page", () => {
    expect(landingGlobeWheelZooms({ ctrlKey: false, metaKey: false })).toBe(false);
  });

  it("zooms on pinch-style wheel events", () => {
    expect(landingGlobeWheelZooms({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(landingGlobeWheelZooms({ ctrlKey: false, metaKey: true })).toBe(true);
  });
});
