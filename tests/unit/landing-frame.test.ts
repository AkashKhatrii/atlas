import { describe, expect, it } from "vitest";
import { landingEdgePad, landingGlobeFrame, labelHitsSafeArea } from "@/lib/globe/landing-frame";

const copy = (width: number) => {
  const pad = width >= 768 ? 40 : 20;
  const shell = Math.min(1152, width);
  const left = (width - shell) / 2 + pad;
  const copyWidth = Math.min(512, width * 0.4);
  return { left, top: 120, right: left + copyWidth, bottom: 540 };
};

describe("landing globe frame", () => {
  it.each([
    [1920, 1080],
    [1440, 900],
    [1280, 800],
    [1024, 768],
  ])("keeps the globe clear of the hero copy at %ix%i", (width, height) => {
    const safe = copy(width);
    const frame = landingGlobeFrame(width, height, 3.45, safe);
    expect(frame.left).toBeGreaterThanOrEqual(safe.right + 20);
    expect(frame.left + frame.radiusPx * 2).toBeLessThanOrEqual(width - landingEdgePad(width) + 1);
    expect(frame.scale).toBeGreaterThan(0.5);
    expect(frame.scale).toBeLessThanOrEqual(1);
  });

  it("parks the globe below the copy on a phone", () => {
    const safe = { left: 20, top: 80, right: 370, bottom: 430 };
    const frame = landingGlobeFrame(390, 844, 4.05, safe);
    expect(frame.top).toBeGreaterThanOrEqual(safe.bottom + 20);
    expect(frame.scale).toBeGreaterThan(0.5);
  });

  it("treats a country name over the hero copy as a collision", () => {
    const safe = { left: 100, top: 120, right: 600, bottom: 520 };
    expect(labelHitsSafeArea(590, 220, 80, 16, safe)).toBe(true);
    expect(labelHitsSafeArea(760, 220, 80, 16, safe)).toBe(false);
  });
});
