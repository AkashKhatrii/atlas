import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";

function webpSize(path: string) {
  const buf = readFileSync(path);
  expect(buf.subarray(0, 4).toString("ascii")).toBe("RIFF");
  expect(buf.subarray(8, 12).toString("ascii")).toBe("WEBP");
  // VP8X canvas size is stored minus one at bytes 24 and 27.
  if (buf.subarray(12, 16).toString("ascii") === "VP8X") {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height };
  }
  throw new Error("expected a VP8X WebP still");
}

describe("landing globe still", () => {
  it("uses a square still so the first paint is a circle", () => {
    expect(LANDING_STILL_SRC).toBe("/globe/earth-globe-still.webp");
    const size = webpSize(`public${LANDING_STILL_SRC}`);
    expect(size.width).toBe(size.height);
    expect(size.width).toBeGreaterThanOrEqual(512);
  });
});
