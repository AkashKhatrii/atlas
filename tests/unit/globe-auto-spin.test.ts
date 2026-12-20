import { describe, expect, it } from "vitest";
import { initialSpin, spinHold, spinInteracted, spinRunning } from "@/lib/globe/auto-spin";

describe("auto-spin timing", () => {
  it("spins until touched, then resumes after 10 seconds", () => {
    let s = initialSpin();
    expect(spinRunning(s, 0, false)).toBe(true);
    s = spinInteracted(s, 1_000);
    expect(spinRunning(s, 5_000, false)).toBe(false);
    expect(spinRunning(s, 10_999, false)).toBe(false);
    expect(spinRunning(s, 11_000, false)).toBe(true);
  });

  it("stays paused while a card is open", () => {
    let s = spinHold(initialSpin(), true, 0);
    expect(spinRunning(s, 60_000, false)).toBe(false);
    s = spinHold(s, false, 60_000);
    expect(spinRunning(s, 69_999, false)).toBe(false);
    expect(spinRunning(s, 70_000, false)).toBe(true);
  });

  it("never spins under reduced motion", () => {
    expect(spinRunning(initialSpin(), 0, true)).toBe(false);
  });
});
