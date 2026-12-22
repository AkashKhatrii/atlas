import type { ProviderRoute, RoutingProvider } from "@/features/routing/types";

/**
 * OSRM road routing. Configure OSRM_BASE_URL with your own instance for
 * production; the public demo server (router.project-osrm.org) only serves the
 * car profile and is subject to a strict usage policy.
 */
export function createOsrmProvider(baseUrl: string): RoutingProvider {
  const base = baseUrl.replace(/\/$/, "");
  return {
    info: {
      id: "osrm",
      name: "OSRM",
      attribution: "Routing © OSRM, map data © OpenStreetMap contributors",
      url: "https://project-osrm.org",
    },
    ttlMinutes: 60 * 24,
    supports: (req) => req.mode === "driving",
    async route(req, signal): Promise<ProviderRoute> {
      const coords = `${req.from.coordinates.lng},${req.from.coordinates.lat};${req.to.coordinates.lng},${req.to.coordinates.lat}`;
      const res = await fetch(`${base}/route/v1/driving/${coords}?overview=simplified&geometries=geojson`, {
        signal,
        headers: { "User-Agent": "ATLAS travel planner" },
      });
      if (!res.ok) throw new Error(`OSRM responded ${res.status}`);
      const data = (await res.json()) as {
        code: string;
        routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
      };
      const route = data.routes?.[0];
      if (data.code !== "Ok" || !route) throw new Error(`OSRM: ${data.code}`);
      return {
        fromSlug: req.from.slug,
        toSlug: req.to.slug,
        mode: "driving",
        distanceKm: Math.round(route.distance / 100) / 10,
        durationMin: Math.round(route.duration / 60),
        geometry: route.geometry.coordinates,
        fare: null,
        provider: this.info,
        verification: "live",
        notes: ["Driving time excludes traffic, parking and car-free village transfers (e.g. Täsch for Zermatt)."],
      };
    },
  };
}
