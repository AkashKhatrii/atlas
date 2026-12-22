import { describe, expect, it } from "vitest";
import { legVehicle } from "@/features/routing/vehicle";
import type { RouteSection } from "@/features/routing/types";
import { swissTransitProvider } from "@/lib/providers/routing/swiss-transit";

const ride = (category: string, departure: string, arrival: string): RouteSection => ({
  kind: "ride",
  label: `${category} 1`,
  category,
  from: "A",
  to: "B",
  departure,
  arrival,
});

describe("legVehicle", () => {
  it("uses the vehicle that carries most of the leg", () => {
    const sections = [
      ride("B", "2026-12-20T09:00:00+01:00", "2026-12-20T09:10:00+01:00"),
      ride("IR", "2026-12-20T09:15:00+01:00", "2026-12-20T10:20:00+01:00"),
      ride("PB", "2026-12-20T10:30:00+01:00", "2026-12-20T10:45:00+01:00"),
    ];
    expect(legVehicle({ mode: "transit", sections })).toBe("train");
    expect(legVehicle({ mode: "transit", sections: [sections[2]] })).toBe("cable-car");
    expect(legVehicle({ mode: "transit", sections: [ride("BAT", "2026-12-20T09:00:00Z", "2026-12-20T10:00:00Z")] })).toBe("boat");
  });

  it("reads older sections from their label and falls back to generic transit", () => {
    expect(legVehicle({ mode: "transit", sections: [{ kind: "ride", label: "FUN 2", from: "", to: "" }] })).toBe("funicular");
    expect(legVehicle({ mode: "transit", sections: [{ kind: "ride", label: "Service", from: "", to: "" }] })).toBe("transit");
    expect(legVehicle({ mode: "transit" })).toBe("transit");
  });

  it("follows the travel mode outside public transport", () => {
    expect(legVehicle({ mode: "driving" })).toBe("car");
    expect(legVehicle({ mode: "walking" })).toBe("walk");
    expect(legVehicle({ mode: "cycling" })).toBe("bike");
  });
});

describe("Swiss timetable provider", () => {
  const point = (slug: string, transitStop: string) => ({
    slug,
    name: slug,
    countryCode: "CH",
    transitStop,
    coordinates: { lng: 8.3, lat: 47.05 },
  });

  it("isn't asked for a connection between places served by the same station", () => {
    expect(swissTransitProvider.supports({ from: point("lucerne", "Luzern"), to: point("chapel-bridge", "Luzern"), mode: "transit" })).toBe(
      false,
    );
    expect(swissTransitProvider.supports({ from: point("lucerne", "Luzern"), to: point("rigi", "Rigi Kulm"), mode: "transit" })).toBe(true);
  });
});
