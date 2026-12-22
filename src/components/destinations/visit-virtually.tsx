"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink, PersonStanding } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { GoogleStreetView, type StreetViewJump, type StreetViewPose } from "@/components/destinations/google-street-view";
import { publicEnv } from "@/config/env";
import { findGoogleStreetViewClient, type VirtualVisitMode } from "@/lib/street-view/find-google-client";
import { emptyStreetViewReason, sourceLabel } from "@/lib/street-view/resolve";
import { streetViewResultSchema, type StreetViewResult } from "@/lib/street-view/types";
import type { LngLat } from "@/types/domain";
import { VirtualVisitMap } from "./virtual-visit-map";

async function fetchStreetView(
  lat: number,
  lng: number,
  mode: VirtualVisitMode,
  signal?: AbortSignal,
): Promise<StreetViewResult> {
  // Prefer the Maps JS StreetViewService when a Google key exists — only needs
  // Maps JavaScript API enabled (Street View Static/Metadata is optional).
  let clientSearched = false;
  if (publicEnv.googleMapsKey) {
    try {
      const google = await findGoogleStreetViewClient(lat, lng, mode);
      if (google) return google;
      clientSearched = true;
      if (mode === "overview") {
        return { source: null, reason: emptyStreetViewReason("no_overview") };
      }
    } catch (error) {
      console.error("[visit-virtually] Google client lookup failed", error);
      // Fall through to the server (Mapillary / clearer config errors).
    }
  }

  // Overview is Google Photo Spheres only — don't fall back to Mapillary curb shots.
  if (mode === "overview") {
    return {
      source: null,
      reason: publicEnv.googleMapsKey
        ? emptyStreetViewReason("no_overview")
        : emptyStreetViewReason("not_configured"),
    };
  }

  const params = new URLSearchParams({ lat: String(lat), lng: String(lng) });
  const res = await fetch(`/api/street-view?${params}`, { signal });
  const raw: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      source: null,
      reason: emptyStreetViewReason("provider_error"),
    };
  }
  const parsed = streetViewResultSchema.parse(raw);
  if (clientSearched && parsed.source === null) {
    return { source: null, reason: emptyStreetViewReason("none_nearby") };
  }
  return parsed;
}

export function VisitVirtuallyButton({ name, coordinates }: { name: string; coordinates: LngLat }) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState(coordinates);
  const [mode, setMode] = useState<VirtualVisitMode>("overview");

  const setOpenAndReset = (next: boolean) => {
    if (next) {
      setRequest(coordinates);
      setMode("overview");
    }
    setOpen(next);
  };

  return (
    <>
      <Button type="button" variant="secondary" size="md" onClick={() => setOpenAndReset(true)}>
        <PersonStanding /> Visit virtually
      </Button>
      <VirtualVisitDialog
        name={name}
        coordinates={coordinates}
        request={request}
        onRequest={setRequest}
        mode={mode}
        onMode={setMode}
        open={open}
        onOpenChange={setOpenAndReset}
      />
    </>
  );
}

function VirtualVisitDialog({
  name,
  coordinates,
  request,
  onRequest,
  mode,
  onMode,
  open,
  onOpenChange,
}: {
  name: string;
  coordinates: LngLat;
  request: LngLat;
  onRequest: (c: LngLat) => void;
  mode: VirtualVisitMode;
  onMode: (m: VirtualVisitMode) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [pose, setPose] = useState<StreetViewPose | null>(null);

  const {
    data: result,
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["street-view", mode, request.lat, request.lng],
    queryFn: ({ signal }) => fetchStreetView(request.lat, request.lng, mode, signal),
    enabled: open,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });

  const loading = open && (isFetching || (!result && !isError));
  const view: StreetViewResult | null = useMemo(() => {
    if (isError) {
      return { source: null, reason: emptyStreetViewReason("provider_error") };
    }
    return result ?? null;
  }, [isError, result]);

  const jump: StreetViewJump | null = useMemo(() => {
    if (!view || view.source !== "google") return null;
    return {
      key: `${mode}:${request.lat},${request.lng}:${view.camera.lat},${view.camera.lng}:${view.panoId ?? ""}`,
      position: view.camera,
      heading: view.heading ?? 0,
      panoId: view.panoId,
      pitch: mode === "overview" ? -8 : 0,
    };
  }, [view, request.lat, request.lng, mode]);

  // Drop stale pose when the map requests a new look-up.
  const poseForRequest = pose && Math.abs(pose.lat - request.lat) < 0.03 && Math.abs(pose.lng - request.lng) < 0.03 ? pose : null;

  const camera = pose ?? (view && view.source ? view.camera : request);
  const heading = pose?.heading ?? (view && view.source === "google" ? (view.heading ?? 0) : 0);

  const description = loading
    ? mode === "overview"
      ? "Looking for a wide view of the place…"
      : "Finding the nearest street camera…"
    : view?.source === "google"
      ? mode === "overview"
        ? "Drag to look around · pin shows where the Photo Sphere stands"
        : "Drag to look around · arrows move along the road · pin follows you"
      : view?.source === "mapillary"
        ? `${sourceLabel("mapillary")} · Google key needed for turn-and-walk with a live pin`
        : "Click a road or lookout on the map";

  const switchMode = (next: VirtualVisitMode) => {
    setPose(null);
    onMode(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={name}
        description={description}
        className="flex max-h-[min(94vh,920px)] w-[calc(100vw-1.25rem)] max-w-5xl flex-col overflow-hidden p-5"
      >
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <Segmented
            label="Visit mode"
            size="sm"
            value={mode}
            onChange={switchMode}
            options={[
              { value: "overview", label: "From above", title: "Wide Photo Sphere when available" },
              { value: "street", label: "Street", title: "Walk the nearest road camera" },
            ]}
          />
        </div>
        <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-2 md:gap-4">
          <div className="flex min-h-[220px] flex-col gap-2 md:min-h-[min(56vh,480px)]">
            <p className="text-[12px] text-muted">
              <span className="mr-2 inline-block size-2.5 rounded-full bg-pine align-middle" />
              Place
              <span className="ml-3 mr-2 inline-block size-2.5 rounded-full bg-[#C45C26] align-middle" />
              You — wedge shows which way you face
            </p>
            {open && (
              <VirtualVisitMap
                key={`${coordinates.lat},${coordinates.lng}`}
                place={coordinates}
                camera={camera}
                heading={heading}
                onRequestLook={(c) => {
                  setPose(null);
                  onRequest(c);
                }}
                className="min-h-[220px] flex-1 overflow-hidden rounded-xl border border-line md:min-h-[min(56vh,480px)]"
              />
            )}
          </div>

          <div className="flex min-h-[220px] flex-col md:min-h-[min(56vh,480px)]">
            {loading && (
              <div className="flex flex-1 items-center justify-center rounded-xl bg-sage-50 text-[13px] text-muted" aria-busy="true">
                {mode === "overview" ? "Looking for a wide view of the place…" : "Finding the nearest street camera…"}
              </div>
            )}
            {!loading && view?.source === "google" && jump && (
              <>
                <div className="relative min-h-[220px] flex-1 overflow-hidden rounded-xl bg-ink/5 md:min-h-0">
                  <GoogleStreetView
                    key={`sv-${coordinates.lat}-${coordinates.lng}-${mode}`}
                    jump={jump}
                    onPose={setPose}
                    className="absolute inset-0"
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] text-muted">
                    Imagery © Google.
                    {mode === "overview"
                      ? " Drag to turn; click the map to try another lookout."
                      : poseForRequest
                        ? " Drag to turn both ways; white arrows walk the street."
                        : " Drag to turn; use the arrows to walk."}
                  </p>
                  <Button asChild variant="ghost" size="sm">
                    <a href={view.externalUrl} target="_blank" rel="noopener noreferrer">
                      Open in Google Street View <ExternalLink />
                    </a>
                  </Button>
                </div>
              </>
            )}
            {!loading && view?.source === "mapillary" && (
              <>
                <div className="relative min-h-[220px] flex-1 overflow-hidden rounded-xl bg-ink/5 md:min-h-0">
                  <iframe
                    key={view.embedUrl}
                    title={`Street-level view near ${name}`}
                    src={view.embedUrl}
                    className="absolute inset-0 size-full border-0"
                    allow="fullscreen; xr-spatial-tracking"
                    allowFullScreen
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] text-muted">
                    Imagery © Mapillary. For turn-and-walk with a live map pin, enable the Maps JavaScript API on your Google key.
                  </p>
                  <Button asChild variant="ghost" size="sm">
                    <a href={view.externalUrl} target="_blank" rel="noopener noreferrer">
                      Open in Mapillary <ExternalLink />
                    </a>
                  </Button>
                </div>
              </>
            )}
            {!loading && view && view.source === null && (
              <div className="flex flex-1 flex-col items-start justify-center gap-2 rounded-xl border border-line bg-sand-50/60 px-4 py-6">
                <p className="font-display text-xl text-pine">
                  {mode === "overview" ? "No wide view here yet" : "No view here yet"}
                </p>
                <p className="max-w-prose text-[13px] leading-relaxed text-muted">{view.reason}</p>
                {mode === "overview" ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => switchMode("street")}>
                    Try Street
                  </Button>
                ) : (
                  <p className="text-[12.5px] text-muted">
                    Click a road or town square — rooftops and open water rarely have street cameras.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
