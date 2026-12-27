import { describe, expect, it, vi } from "vitest";
import { deriveLegs } from "@/features/itineraries/operations";
import { tripWith } from "./fixtures";

vi.mock("server-only", () => ({}));

describe("departure leg", () => {
  it("ends the last day with the journey to the departure city", () => {
    const trip = tripWith([["zurich"], ["lucerne"]], { departureSlug: "zurich" });
    const legs = deriveLegs(trip);
    const departure = legs.find((l) => l.kind === "to-departure");
    expect(departure).toMatchObject({ fromSlug: "lucerne", toSlug: "zurich", dayIndex: 1 });
    expect(legs.filter((l) => l.kind === "to-departure")).toHaveLength(1);
  });

  it("adds no departure leg when the traveller already ends at the departure city", () => {
    const trip = tripWith([["zurich"], ["zurich"]], { departureSlug: "zurich" });
    expect(deriveLegs(trip).some((l) => l.kind === "to-departure")).toBe(false);
  });

  it("adds no departure leg when no departure city is set", () => {
    const trip = tripWith([["zurich"], ["lucerne"]]);
    expect(deriveLegs(trip).some((l) => l.kind === "to-departure")).toBe(false);
  });

  it("travels from the previous place on a last day with no stops", () => {
    const trip = tripWith([["zurich"], []], { departureSlug: "lucerne" });
    const departure = deriveLegs(trip).find((l) => l.kind === "to-departure");
    expect(departure).toMatchObject({ fromSlug: "zurich", toSlug: "lucerne", dayIndex: 1 });
  });
});
