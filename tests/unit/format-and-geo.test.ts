import { describe, expect, it } from "vitest";
import { boundsOf, decodePolyline, haversineKm } from "@/lib/geo";
import { formatDistance, formatDuration, formatMonths } from "@/lib/units";
import { uid } from "@/lib/utils";

describe("geo", () => {
  it("computes great-circle distances", () => {
    // Zurich HB → Bern (≈ 95 km straight line).
    const km = haversineKm({ lng: 8.5402, lat: 47.3782 }, { lng: 7.4391, lat: 46.949 });
    expect(km).toBeGreaterThan(93);
    expect(km).toBeLessThan(97);
  });

  it("decodes Google encoded polylines", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });

  it("bounds a set of points", () => {
    expect(boundsOf([])).toBeNull();
    expect(
      boundsOf([
        { lng: 7, lat: 46 },
        { lng: 9, lat: 47 },
      ]),
    ).toEqual([
      [7, 46],
      [9, 47],
    ]);
  });
});

describe("formatting", () => {
  it("formats month ranges, including a wrap over the new year", () => {
    expect(formatMonths([5, 6, 7, 8, 9, 10])).toBe("May–Oct");
    expect(formatMonths([12, 1, 2])).toBe("Dec–Feb");
    expect(formatMonths([1, 2, 6, 7, 12])).toBe("Jun–Jul, Dec–Feb");
    expect(formatMonths([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe("Year-round");
  });

  it("formats durations and distances", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(192)).toBe("3 h 12 min");
    expect(formatDistance(4.26)).toBe("4.3 km");
    expect(formatDistance(100, "mi")).toBe("62 mi");
  });
});

describe("uid", () => {
  it("creates RFC 4122 v4 UUIDs (required by the cloud schema)", () => {
    expect(uid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
