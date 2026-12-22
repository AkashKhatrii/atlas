import { describe, expect, it } from "vitest";
import { estimateLabelWidth, placeLabels } from "@/lib/maps/label-placement";

const label = (key: string, x: number, y: number, priority: number, text = key) => ({
  key,
  x,
  y,
  priority,
  width: estimateLabelWidth(text),
});

describe("placeLabels", () => {
  it("shows every label when nothing overlaps", () => {
    const shown = placeLabels([label("a", 0, 0, 1), label("b", 0, 100, 1), label("c", 300, 0, 1)]);
    expect([...shown].sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps the higher-priority label when two collide", () => {
    const shown = placeLabels([label("Castel Sant'Angelo", 0, 0, 5), label("Sistine Chapel", 4, 6, 9)]);
    expect([...shown]).toEqual(["Sistine Chapel"]);
  });

  it("hides a label that would cover another pin", () => {
    // b's pin sits where a's label is drawn, to the right of a.
    const shown = placeLabels([label("a long label", 0, 0, 9), label("b", 60, 0, 1)]);
    expect(shown.has("a long label")).toBe(false);
    expect(shown.has("b")).toBe(true);
  });

  it("treats clusters as obstacles", () => {
    const shown = placeLabels([label("a", 0, 0, 1)], [{ x: 40, y: 0, radius: 18 }]);
    expect(shown.size).toBe(0);
  });
});
