/** Minimal Google Maps typings for interactive Street View (no @types package required). */
declare namespace google {
  namespace maps {
    class LatLng {
      constructor(lat: number, lng: number);
      lat(): number;
      lng(): number;
    }

    interface LatLngLiteral {
      lat: number;
      lng: number;
    }

    interface StreetViewPov {
      heading: number;
      pitch: number;
    }

    interface StreetViewPanoramaOptions {
      position?: LatLng | LatLngLiteral;
      pano?: string;
      pov?: StreetViewPov;
      zoom?: number;
      visible?: boolean;
      addressControl?: boolean;
      fullscreenControl?: boolean;
      linksControl?: boolean;
      panControl?: boolean;
      enableCloseButton?: boolean;
      motionTracking?: boolean;
      motionTrackingControl?: boolean;
      clickToGo?: boolean;
      scrollwheel?: boolean;
    }

    interface MapsEventListener {
      remove(): void;
    }

    class StreetViewPanorama {
      constructor(container: HTMLElement, opts?: StreetViewPanoramaOptions);
      setPosition(latLng: LatLng | LatLngLiteral | null): void;
      setPano(pano: string): void;
      setPov(pov: StreetViewPov): void;
      getPosition(): LatLng | null;
      getPano(): string;
      getPov(): StreetViewPov;
      getZoom(): number;
      setZoom(zoom: number): void;
      setOptions(opts: StreetViewPanoramaOptions): void;
      addListener(eventName: string, handler: () => void): MapsEventListener;
    }

    enum StreetViewStatus {
      OK = "OK",
      UNKNOWN_ERROR = "UNKNOWN_ERROR",
      ZERO_RESULTS = "ZERO_RESULTS",
    }

    enum StreetViewSource {
      DEFAULT = "default",
      OUTDOOR = "outdoor",
    }

    enum StreetViewPreference {
      BEST = "best",
      NEAREST = "nearest",
    }

    interface StreetViewLocation {
      description?: string;
      latLng?: LatLng;
      pano: string;
      shortDescription?: string;
    }

    interface StreetViewPanoramaData {
      location?: StreetViewLocation;
    }

    interface StreetViewLocationRequest {
      location?: LatLng | LatLngLiteral;
      radius?: number;
      source?: StreetViewSource;
      preference?: StreetViewPreference;
    }

    type StreetViewPanoramaDataCallback = (
      data: StreetViewPanoramaData | null,
      status: StreetViewStatus,
    ) => void;

    class StreetViewService {
      getPanorama(request: StreetViewLocationRequest, callback: StreetViewPanoramaDataCallback): void;
    }
  }
}

declare const google: {
  maps: typeof google.maps;
};
