import { publicEnv } from "@/config/env";

declare global {
  interface Window {
    google?: typeof google;
    __atlasGoogleMapsPromise?: Promise<typeof google.maps>;
  }
}

/** Loads the Maps JavaScript API once (needed for interactive Street View). */
export function loadGoogleMaps(): Promise<typeof google.maps> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Maps can only load in the browser"));
  }
  if (window.google?.maps?.StreetViewPanorama) {
    return Promise.resolve(window.google.maps);
  }
  if (window.__atlasGoogleMapsPromise) return window.__atlasGoogleMapsPromise;

  const key = publicEnv.googleMapsKey;
  if (!key) {
    return Promise.reject(new Error("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not set"));
  }

  window.__atlasGoogleMapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
    script.async = true;
    script.onload = () => {
      if (!window.google?.maps?.StreetViewPanorama) {
        reject(new Error("Google Maps loaded without Street View. Enable the Maps JavaScript API."));
        return;
      }
      resolve(window.google.maps);
    };
    script.onerror = () => reject(new Error("Could not load the Google Maps script"));
    document.head.appendChild(script);
  });

  return window.__atlasGoogleMapsPromise;
}
