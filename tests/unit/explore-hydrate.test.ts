import { describe, expect, it } from "vitest";
import { readPersistedMapMode } from "@/stores/explore";

describe("persisted map mode", () => {
  it("reads a saved Globe preference before the map is created", () => {
    const raw = JSON.stringify({ state: { mapMode: "globe", terrain3d: false, continent: "asia" }, version: 1 });
    expect(readPersistedMapMode(raw)).toBe("globe");
  });

  it("falls back to Classic when nothing is saved", () => {
    expect(readPersistedMapMode(null)).toBe("classic");
    expect(readPersistedMapMode("{")).toBe("classic");
  });
});
