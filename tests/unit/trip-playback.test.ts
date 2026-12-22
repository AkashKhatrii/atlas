import { describe, expect, it } from "vitest";
import type { MapRoute, MapTripStop } from "@/components/map/types";
import { buildPlaybackScenes, followZoom, routesForHop, traceRoute, travelMaxZoom } from "@/features/itineraries/trip-playback";
import { pointAlong } from "@/lib/geo";

const stop = (id: string, slug: string, order: number, lng: number, lat: number): MapTripStop => ({
  id,
  slug,
  name: slug,
  coordinates: { lng, lat },
  order,
  dayIndex: 0,
  category: "city",
});

describe("trip playback", () => {
  it("walks a line from start to end", () => {
    const line: [number, number][] = [
      [8, 47],
      [8, 46],
    ];
    expect(pointAlong(line, 0)).toMatchObject({ lng: 8, lat: 47 });
    expect(pointAlong(line, 1)).toMatchObject({ lng: 8, lat: 46 });
    const mid = pointAlong(line, 0.5);
    expect(mid.lat).toBeGreaterThan(46);
    expect(mid.lat).toBeLessThan(47);
  });

  it("visits each stop and travels the matching route between them", () => {
    const stops = [stop("a", "zurich", 1, 8.54, 47.37), stop("b", "lucerne", 2, 8.31, 47.05)];
    const routes: MapRoute[] = [
      {
        id: "r1",
        legKey: "zurich>lucerne",
        stayLeg: false,
        dayIndex: 0,
        mode: "transit",
        vehicle: "train",
        durationMin: 45,
        verification: "live",
        geometry: [
          [8.54, 47.37],
          [8.4, 47.2],
          [8.31, 47.05],
        ],
        from: stops[0].coordinates,
        to: stops[1].coordinates,
      },
    ];
    const scenes = buildPlaybackScenes(stops, routes);
    expect(scenes.map((s) => s.kind)).toEqual(["visit", "travel", "visit"]);
    expect(scenes[1]).toMatchObject({ kind: "travel", vehicle: "train", toSlug: "lucerne", estimated: false, legKeys: ["zurich>lucerne"] });
    expect(scenes[1].kind === "travel" && scenes[1].lengthKm).toBeGreaterThan(30);
  });

  it("follows the drawn route, including connectors and a stay in between", () => {
    const alMamzar = stop("a", "al-mamzar", 1, 55.36, 25.29);
    const burj = stop("b", "burj-khalifa", 2, 55.27, 25.19);
    const routes: MapRoute[] = [
      {
        id: "wrong",
        legKey: "dubai-mall>al-mamzar-beach",
        stayLeg: false,
        dayIndex: 0,
        mode: "transit",
        vehicle: "bus",
        durationMin: 10,
        verification: "demo",
        geometry: [
          [55.1, 25.1],
          [55.2, 25.2],
        ],
      },
      {
        id: "to-stay",
        legKey: "al-mamzar>dubai",
        stayLeg: true,
        dayIndex: 0,
        mode: "transit",
        vehicle: "bus",
        durationMin: 20,
        verification: "demo",
        geometry: [
          [55.35, 25.28],
          [55.33, 25.25],
        ],
        from: alMamzar.coordinates,
        to: { lng: 55.3, lat: 25.22 },
      },
      {
        id: "from-stay",
        legKey: "dubai>burj-khalifa",
        stayLeg: true,
        dayIndex: 1,
        mode: "transit",
        vehicle: "bus",
        durationMin: 25,
        verification: "demo",
        geometry: [
          [55.29, 25.2],
          [55.274, 25.197],
        ],
        from: { lng: 55.3, lat: 25.22 },
        to: burj.coordinates,
      },
    ];
    expect(routesForHop(alMamzar, burj, routes).map((route) => route.id)).toEqual(["to-stay", "from-stay"]);
    const scenes = buildPlaybackScenes([alMamzar, burj], routes);
    const travel = scenes[1];
    expect(travel.kind).toBe("travel");
    if (travel.kind !== "travel") return;
    expect(travel.geometry[0]).toEqual([alMamzar.coordinates.lng, alMamzar.coordinates.lat]);
    expect(travel.geometry.at(-1)).toEqual([burj.coordinates.lng, burj.coordinates.lat]);
    expect(travel.geometry.some(([lng, lat]) => lng === 55.1 && lat === 25.1)).toBe(false);
  });

  it("turns a reversed timetable around so the vehicle leaves the source", () => {
    const route: MapRoute = {
      id: "r",
      legKey: "a>b",
      stayLeg: false,
      dayIndex: 0,
      mode: "transit",
      vehicle: "train",
      durationMin: 40,
      verification: "live",
      geometry: [
        [8.31, 47.05],
        [8.4, 47.2],
        [8.54, 47.37],
      ],
      from: { lng: 8.54, lat: 47.37 },
      to: { lng: 8.31, lat: 47.05 },
    };
    const traced = traceRoute(route);
    expect(traced[0][0]).toBeCloseTo(8.54);
    expect(traced.at(-1)?.[0]).toBeCloseTo(8.31);
  });

  it("zooms closer for a short hop than a long ride", () => {
    expect(travelMaxZoom(0.3)).toBeGreaterThan(travelMaxZoom(8));
    expect(followZoom(0.4)).toBeGreaterThan(followZoom(30));
  });
});
