"use client";

import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "@/lib/street-view/load-google-maps";
import type { LngLat } from "@/types/domain";

export type StreetViewPose = LngLat & { heading: number };

export type StreetViewJump = {
  /** Changes when the user clicks the map or opens a new place. */
  key: string;
  position: LngLat;
  heading: number;
  panoId?: string;
  /** Slight downward tilt for lookout / Photo Sphere views. */
  pitch?: number;
};

/**
 * Interactive Google Street View: drag to look both ways, use the arrows to move
 * along the road. Reports position + heading so the map pin can stay in sync.
 */
export function GoogleStreetView({
  jump,
  onPose,
  className,
}: {
  jump: StreetViewJump;
  onPose: (pose: StreetViewPose) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const panoRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const onPoseRef = useRef(onPose);
  const syncingFromParent = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onPoseRef.current = onPose;
  }, [onPose]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let listeners: google.maps.MapsEventListener[] = [];

    loadGoogleMaps()
      .then((maps) => {
        if (cancelled || !containerRef.current) return;
        const pano = new maps.StreetViewPanorama(containerRef.current, {
          position: { lat: jump.position.lat, lng: jump.position.lng },
          ...(jump.panoId ? { pano: jump.panoId } : {}),
          pov: { heading: jump.heading, pitch: jump.pitch ?? 0 },
          zoom: jump.pitch != null && jump.pitch < 0 ? 0.5 : 1,
          visible: true,
          addressControl: false,
          fullscreenControl: true,
          linksControl: true,
          panControl: true,
          enableCloseButton: false,
          motionTracking: false,
          motionTrackingControl: false,
          clickToGo: true,
          scrollwheel: false,
        });
        panoRef.current = pano;

        const emit = () => {
          if (syncingFromParent.current) return;
          const pos = pano.getPosition();
          if (!pos) return;
          onPoseRef.current({
            lat: pos.lat(),
            lng: pos.lng(),
            heading: pano.getPov().heading,
          });
        };

        listeners = [
          pano.addListener("position_changed", emit),
          pano.addListener("pov_changed", emit),
          pano.addListener("pano_changed", emit),
        ];
        setReady(true);
        emit();
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "Could not start interactive Street View. Enable the Maps JavaScript API for your Google key.",
          );
        }
      });

    return () => {
      cancelled = true;
      for (const l of listeners) l.remove();
      panoRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once per dialog open
  }, []);

  // Apply map clicks / new resolved panoramas without remounting the viewer.
  useEffect(() => {
    const pano = panoRef.current;
    if (!pano || !ready) return;
    syncingFromParent.current = true;
    if (jump.panoId) pano.setPano(jump.panoId);
    pano.setPosition({ lat: jump.position.lat, lng: jump.position.lng });
    pano.setPov({ heading: jump.heading, pitch: jump.pitch ?? 0 });
    if (jump.pitch != null && jump.pitch < 0) pano.setZoom(0.5);
    else pano.setZoom(1);
    const t = window.setTimeout(() => {
      syncingFromParent.current = false;
      const pos = pano.getPosition();
      if (pos) {
        onPoseRef.current({
          lat: pos.lat(),
          lng: pos.lng(),
          heading: pano.getPov().heading,
        });
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [jump.key, jump.position.lat, jump.position.lng, jump.heading, jump.panoId, jump.pitch, ready]);

  return (
    <div className={className}>
      <div ref={containerRef} className="absolute inset-0 touch-manipulation" aria-label="Interactive street view" />
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-sand-50/95 p-4 text-center text-[13px] text-muted">{error}</div>
      )}
    </div>
  );
}
