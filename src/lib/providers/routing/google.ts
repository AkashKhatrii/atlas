import { decodePolyline } from "@/lib/geo";
import type { TravelMode } from "@/features/itineraries/types";
import type { ProviderRoute, RouteSection, RoutingProvider } from "@/features/routing/types";
import type { CurrencyCode, PriceInfo } from "@/types/domain";
import { CURRENCIES } from "@/types/domain";

/** Google Routes API (computeRoutes). Requires GOOGLE_ROUTES_API_KEY. */
const MODE: Record<TravelMode, string> = {
  driving: "DRIVE",
  walking: "WALK",
  cycling: "BICYCLE",
  transit: "TRANSIT",
};

interface GoogleRoute {
  distanceMeters?: number;
  duration?: string;
  polyline?: { encodedPolyline?: string };
  travelAdvisory?: { transitFare?: { currencyCode: string; units?: string; nanos?: number } };
  legs?: {
    steps?: {
      transitDetails?: {
        stopDetails?: { departureStop?: { name?: string }; arrivalStop?: { name?: string }; departureTime?: string; arrivalTime?: string };
        transitLine?: { nameShort?: string; name?: string; agencies?: { name?: string }[]; vehicle?: { type?: string } };
      };
    }[];
  }[];
}

export function createGoogleRoutesProvider(apiKey: string): RoutingProvider {
  return {
    info: {
      id: "google-routes",
      name: "Google Routes",
      attribution: "Routes © Google",
      url: "https://developers.google.com/maps/documentation/routes",
    },
    ttlMinutes: 30,
    supports: () => true,
    async route(req, signal): Promise<ProviderRoute> {
      const body: Record<string, unknown> = {
        origin: { location: { latLng: { latitude: req.from.coordinates.lat, longitude: req.from.coordinates.lng } } },
        destination: { location: { latLng: { latitude: req.to.coordinates.lat, longitude: req.to.coordinates.lng } } },
        travelMode: MODE[req.mode],
      };
      if (req.mode === "transit" && req.date) {
        const departure = new Date(`${req.date}T09:00:00`);
        if (departure.getTime() > Date.now()) body.departureTime = departure.toISOString();
      }
      const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.travelAdvisory.transitFare,routes.legs.steps.transitDetails",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Google Routes responded ${res.status}`);
      const data = (await res.json()) as { routes?: GoogleRoute[] };
      const route = data.routes?.[0];
      if (!route?.distanceMeters || !route.duration) throw new Error("Google Routes returned no route");

      const sections: RouteSection[] = [];
      for (const step of route.legs?.flatMap((l) => l.steps ?? []) ?? []) {
        const td = step.transitDetails;
        if (!td) continue;
        sections.push({
          kind: "ride",
          label: td.transitLine?.nameShort ?? td.transitLine?.name ?? "Transit",
          category: td.transitLine?.vehicle?.type,
          from: td.stopDetails?.departureStop?.name ?? "",
          to: td.stopDetails?.arrivalStop?.name ?? "",
          departure: td.stopDetails?.departureTime,
          arrival: td.stopDetails?.arrivalTime,
          operator: td.transitLine?.agencies?.[0]?.name,
        });
      }

      let fare: PriceInfo | null = null;
      const f = route.travelAdvisory?.transitFare;
      if (f && (CURRENCIES as readonly string[]).includes(f.currencyCode)) {
        fare = {
          label: "Provider fare (per adult)",
          amount: Number(f.units ?? 0) + (f.nanos ?? 0) / 1e9,
          currency: f.currencyCode as CurrencyCode,
          confidence: "verified",
          note: "Fare reported by Google Routes for this connection.",
        };
      }

      return {
        fromSlug: req.from.slug,
        toSlug: req.to.slug,
        mode: req.mode,
        distanceKm: Math.round(route.distanceMeters / 100) / 10,
        durationMin: Math.round(parseFloat(route.duration) / 60),
        geometry: route.polyline?.encodedPolyline ? decodePolyline(route.polyline.encodedPolyline) : [],
        sections: sections.length ? sections : undefined,
        transfers: sections.length ? Math.max(0, sections.length - 1) : undefined,
        departure: sections[0]?.departure,
        arrival: sections.at(-1)?.arrival,
        fare,
        provider: this.info,
        verification: "live",
      };
    },
  };
}
