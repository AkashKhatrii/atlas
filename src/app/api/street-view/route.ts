import { z } from "zod";
import { publicEnv } from "@/config/env";
import { serverEnv } from "@/config/server-env";
import { ApiError, handler, json } from "@/lib/api/http";
import { GoogleStreetViewConfigError, lookupGoogleStreetView } from "@/lib/providers/street-view/google";
import { lookupMapillary } from "@/lib/providers/street-view/mapillary";
import { chooseStreetViewSource, emptyStreetViewReason } from "@/lib/street-view/resolve";
import type { StreetViewResult } from "@/lib/street-view/types";

const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const GET = handler(async (request: Request) => {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({ lat: url.searchParams.get("lat"), lng: url.searchParams.get("lng") });
  if (!parsed.success) throw new ApiError(400, "lat and lng are required");

  const { lat, lng } = parsed.data;
  const googleKey = publicEnv.googleMapsKey;
  const mapillaryToken = serverEnv.mapillaryToken;
  const preferred = chooseStreetViewSource({
    googleAvailable: Boolean(googleKey),
    mapillaryAvailable: Boolean(mapillaryToken),
  });

  if (!preferred) {
    return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("not_configured") });
  }

  try {
    if (preferred === "google" && googleKey) {
      try {
        const google = await lookupGoogleStreetView(lat, lng, googleKey);
        if (google) return json(google);
      } catch (error) {
        if (error instanceof GoogleStreetViewConfigError) {
          // Fall through to Mapillary when Static metadata isn’t enabled for the key.
          if (!mapillaryToken) {
            return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("google_api_not_enabled") });
          }
        } else {
          throw error;
        }
      }
      if (mapillaryToken) {
        const mapillary = await lookupMapillary(lat, lng, mapillaryToken);
        if (mapillary) return json(mapillary);
      }
      return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("none_nearby") });
    }

    if (mapillaryToken) {
      const mapillary = await lookupMapillary(lat, lng, mapillaryToken);
      if (mapillary) return json(mapillary);
      return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("none_nearby") });
    }

    return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("not_configured") });
  } catch (error) {
    console.error("[street-view]", error);
    return json<StreetViewResult>({ source: null, reason: emptyStreetViewReason("provider_error") });
  }
});
