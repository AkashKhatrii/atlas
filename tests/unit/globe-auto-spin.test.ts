import { describe, expect, it } from "vitest";
import { initialSpin, spinHold, spinInteracted, spinRunning } from "@/lib/globe/auto-spin";

describe("auto-spin timing", () => {
  it("keeps spinning after a click or drag", () => {
    let s = initialSpin();
    expect(spinRunning(s, 0, false)).toBe(true);
    s = spinInteracted(s, 1_000);
    expect(spinRunning(s, 1_000, false)).toBe(true);
    expect(spinRunning(s, 5_000, false)).toBe(true);
  });

  it("stays paused while a card is open", () => {
    let s = spinHold(initialSpin(), true, 0);
    expect(spinRunning(s, 60_000, false)).toBe(false);
    s = spinHold(s, false, 60_000);
    expect(spinRunning(s, 60_000, false)).toBe(true);
  });

  it("does not restart a pause when hold stays off", () => {
    let s = spinHold(initialSpin(), true, 0);
    s = spinHold(s, false, 5_000);
    s = spinHold(s, false, 8_000);
    expect(spinRunning(s, 8_000, false)).toBe(true);
  });

  it("never spins under reduced motion", () => {
    expect(spinRunning(initialSpin(), 0, true)).toBe(false);
  });
});
