"use client";

import { useQueries } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { AtlasMapLazy } from "@/components/map/atlas-map-lazy";
import type { MapRoute, MapTripStop } from "@/components/map/types";
import { VehicleIcon } from "@/components/routing/mode-icon";
import { Button } from "@/components/ui/button";
import type { PlaceDetail } from "@/features/destinations/summary";
import {
  buildPlaybackScenes,
  followZoom,
  PHOTO_MS,
  travelMaxZoom,
  travelMs,
  VISIT_MS,
  visitZoom,
} from "@/features/itineraries/trip-playback";
import { VEHICLE_LABELS } from "@/features/routing/vehicle";
import { boundsOf, pointAlong } from "@/lib/geo";
import { formatDistance, formatDuration } from "@/lib/units";
import { cn } from "@/lib/utils";
import type { MediaAsset } from "@/types/domain";
import type { MapFocus } from "@/stores/explore";

async function fetchPlace(slug: string, signal: AbortSignal): Promise<PlaceDetail> {
  const res = await fetch(`/api/destinations/${slug}`, { signal });
  if (!res.ok) throw new Error("Place unavailable");
  return (await res.json()) as PlaceDetail;
}

function preloadShots(shots: MediaAsset[]) {
  for (const shot of shots) {
    const img = new window.Image();
    img.src = shot.url;
  }
}

function PlaybackPhoto({
  shots,
  index,
  alt,
  loading,
  reduced,
}: {
  shots: MediaAsset[];
  index: number;
  alt: string;
  loading: boolean;
  reduced: boolean;
}) {
  const current = shots[index] ?? shots[0] ?? null;
  const [readyUrls, setReadyUrls] = useState<string[]>([]);
  const [held, setHeld] = useState<MediaAsset | null>(null);
  const currentReady = Boolean(current && readyUrls.includes(current.url));
  const underlay = currentReady ? current : held;

  const markReady = (shot: MediaAsset) => {
    setReadyUrls((urls) => (urls.includes(shot.url) ? urls : [...urls, shot.url]));
    setHeld(shot);
  };

  if (!underlay && !current) {
    return (
      <div className="grid h-full place-items-center px-4 text-center text-[13px] text-white/70">
        {loading ? "Loading photos…" : "No photo for this place yet."}
      </div>
    );
  }

  const crossfade = Boolean(current && underlay && current.url !== underlay.url);

  return (
    <>
      {underlay && crossfade && (
        <Image src={underlay.url} alt={alt} fill unoptimized sizes="(min-width: 768px) 42vw, 100vw" className="object-cover" />
      )}
      {current && (
        <Image
          src={current.url}
          alt={crossfade ? "" : alt}
          fill
          unoptimized
          sizes="(min-width: 768px) 42vw, 100vw"
          onLoad={() => markReady(current)}
          className={cn(
            "object-cover",
            crossfade && !reduced && "transition-opacity duration-500 ease-out",
            crossfade && !currentReady ? "opacity-0" : "opacity-100",
          )}
        />
      )}
    </>
  );
}

export function TripPlayback({
  title,
  stops,
  routes,
  onClose,
}: {
  title: string;
  stops: MapTripStop[];
  routes: MapRoute[];
  onClose: () => void;
}) {
  const scenes = useMemo(() => buildPlaybackScenes(stops, routes), [stops, routes]);
  const slugs = useMemo(() => [...new Set(stops.map((s) => s.slug))], [stops]);
  const details = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: ["place", slug],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchPlace(slug, signal),
      staleTime: Infinity,
    })),
  });
  const mediaBySlug = useMemo(() => {
    const map = new Map<string, { summary: string; media: MediaAsset[] }>();
    details.forEach((q, i) => {
      if (q.data) map.set(slugs[i], { summary: q.data.place.summary, media: q.data.place.media });
    });
    return map;
  }, [details, slugs]);
  const mediaRef = useRef(mediaBySlug);
  const elapsedRef = useRef({ index: 0, ms: 0 });
  useEffect(() => {
    mediaRef.current = mediaBySlug;
  }, [mediaBySlug]);

  useEffect(() => {
    for (const entry of mediaBySlug.values()) preloadShots(entry.media.slice(0, 8));
  }, [mediaBySlug]);

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const markMapReady = useCallback(() => setMapReady(true), []);
  const [clock, setClock] = useState({ index: 0, progress: 0, photo: 0 });
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const scene = scenes[index] ?? null;
  const done = index >= scenes.length;
  const progress = clock.index === index ? clock.progress : 0;
  const photo = clock.index === index ? clock.photo : 0;
  const cameraMs = reduced ? 0 : 1100;

  const focus = useMemo<MapFocus | null>(() => {
    if (!scene) return null;
    if (scene.kind === "visit") {
      return {
        kind: "point",
        center: [scene.coordinates.lng, scene.coordinates.lat],
        zoom: visitZoom(),
        key: index + 1,
        duration: cameraMs,
      };
    }
    if (!reduced) return null;
    const bounds = boundsOf(scene.geometry.map(([lng, lat]) => ({ lng, lat })));
    return bounds
      ? { kind: "bounds", bounds, maxZoom: travelMaxZoom(scene.lengthKm), key: index + 1, duration: cameraMs }
      : null;
  }, [scene, index, cameraMs, reduced]);

  const goTo = useCallback((delta: number) => {
    setIndex((current) => {
      const next = Math.min(scenes.length, Math.max(0, current + delta));
      elapsedRef.current = { index: next, ms: 0 };
      return next;
    });
    setClock((clock) => ({ index: clock.index, progress: 0, photo: 0 }));
  }, [scenes.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      }
      if (e.key === "ArrowRight") goTo(1);
      if (e.key === "ArrowLeft") goTo(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, goTo]);

  useEffect(() => {
    if (!playing || !mapReady || !scene || done) return;
    const duration = scene.kind === "visit" ? VISIT_MS : travelMs(scene, reduced);
    const started = performance.now() - (elapsedRef.current.index === index ? elapsedRef.current.ms : 0);
    let raf = 0;
    const tick = (now: number) => {
      const elapsed = now - started;
      elapsedRef.current = { index, ms: elapsed };
      const t = Math.min(1, elapsed / duration);
      const shots = scene.kind === "visit" ? (mediaRef.current.get(scene.slug)?.media.length ?? 0) : 0;
      const nextPhoto = shots > 1 ? Math.floor(elapsed / PHOTO_MS) % shots : 0;
      setClock({ index, progress: t, photo: nextPhoto });
      if (t >= 1) {
        elapsedRef.current = { index: index + 1, ms: 0 };
        setIndex((i) => i + 1);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, mapReady, scene, done, reduced, index]);

  const vehicle =
    scene?.kind === "travel"
      ? (() => {
          const point = pointAlong(scene.geometry, reduced ? 1 : progress);
          return { lng: point.lng, lat: point.lat, vehicle: scene.vehicle };
        })()
      : null;
  const follow =
    vehicle && !reduced && scene?.kind === "travel"
      ? { center: [vehicle.lng, vehicle.lat] as [number, number], zoom: followZoom(scene.lengthKm) }
      : null;
  const visit = scene?.kind === "visit" ? scene : null;
  const detail = visit ? mediaBySlug.get(visit.slug) : null;
  const shots = detail?.media ?? [];
  const currentPhoto = shots[photo] ?? shots[0];
  const photosLoading = Boolean(visit) && details.some((q, i) => slugs[i] === visit?.slug && q.isLoading);
  const visitCount = stops.length;
  const focusSlugs =
    scene?.kind === "visit" ? [scene.slug] : scene?.kind === "travel" ? [scene.fromSlug, scene.toSlug] : null;
  const selectedSlug = visit?.slug ?? (scene?.kind === "travel" ? scene.toSlug : null);
  const padding =
    visit || done
      ? { top: 96, right: 56, bottom: 430, left: 56 }
      : { top: 96, right: 56, bottom: 200, left: 56 };

  return (
    <div className="fixed inset-0 z-[80] bg-[#0c1210] text-white" role="dialog" aria-modal="true" aria-label={`Play ${title}`}>
      <AtlasMapLazy
        places={[]}
        selectedSlug={selectedSlug}
        onSelectPlace={() => {}}
        mode="classic"
        terrain3d={false}
        focus={focus}
        follow={follow}
        stops={stops}
        routes={routes}
        playbackVehicle={vehicle}
        activeLegKeys={scene?.kind === "travel" ? scene.legKeys : null}
        hideLegLabels
        playbackFocusSlugs={focusSlugs}
        padding={padding}
        onReady={markMapReady}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4">
        <div className="pointer-events-auto rounded-2xl bg-[#0c1210]/75 px-4 py-3 backdrop-blur">
          <p className="text-[11px] uppercase tracking-[0.16em] text-white/70">Playing trip</p>
          <h2 className="font-display text-[28px] leading-none">{title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto grid size-11 place-items-center rounded-full bg-[#0c1210]/75"
          aria-label="Close trip playback"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-10 p-4">
        <div
          className={cn(
            "mx-auto flex flex-col gap-3 rounded-3xl bg-[#0c1210]/86 p-4 backdrop-blur",
            visit || done ? "max-w-5xl" : "max-w-3xl",
          )}
        >
          {done ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-display text-2xl">Trip complete</p>
                <p className="text-[13px] text-white/70">You reached the last stop.</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    elapsedRef.current = { index: 0, ms: 0 };
                    setClock({ index: 0, progress: 0, photo: 0 });
                    setIndex(0);
                    setPlaying(true);
                  }}
                >
                  Replay
                </Button>
                <Button onClick={onClose}>Close</Button>
              </div>
            </div>
          ) : visit ? (
            <div className="grid gap-4 md:grid-cols-[minmax(280px,42%)_1fr] md:items-stretch">
              <div className="relative min-h-[240px] overflow-hidden rounded-2xl bg-white/10 md:min-h-[340px]">
                <PlaybackPhoto
                  shots={shots}
                  index={photo}
                  alt={visit.name}
                  loading={photosLoading}
                  reduced={reduced}
                />
                {shots.length > 1 && (
                  <div className="absolute bottom-3 left-3 flex gap-1.5">
                    {shots.slice(0, 8).map((shot, i) => (
                      <span
                        key={shot.url}
                        className={cn("h-2 rounded-full bg-white/55 shadow-sm", i === photo ? "w-6 bg-white" : "w-2")}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-col justify-center py-1">
                <p className="text-[11px] uppercase tracking-[0.14em] text-white/60">
                  Day {visit.dayIndex + 1} · Stop {visit.order} of {visitCount}
                </p>
                <h3 className="font-display text-[34px] leading-tight md:text-[40px]">{visit.name}</h3>
                <p className="mt-2 line-clamp-4 text-[15px] leading-relaxed text-white/80">
                  {detail?.summary ?? "Arriving at this stop."}
                </p>
                {currentPhoto?.author && (
                  <p className="mt-3 text-[11px] text-white/45">Photo: {currentPhoto.author}</p>
                )}
              </div>
            </div>
          ) : scene?.kind === "travel" ? (
            <div className="flex items-center gap-3">
              <div className="grid size-14 place-items-center rounded-full bg-white/10">
                <VehicleIcon vehicle={scene.vehicle} className="size-6" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.14em] text-white/60">
                  {VEHICLE_LABELS[scene.vehicle]}
                  {scene.durationMin ? ` · ${formatDuration(scene.durationMin)}` : ""}
                  {scene.lengthKm > 0 ? ` · ${formatDistance(scene.lengthKm)}` : ""}
                  {scene.estimated ? " · estimated route" : ""}
                </p>
                <h3 className="font-display text-[28px] leading-tight">
                  {scene.fromName} → {scene.toName}
                </h3>
              </div>
            </div>
          ) : null}

          {!done && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full bg-white/10"
                aria-label="Previous stop"
                onClick={() => goTo(-1)}
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full bg-white text-pine"
                aria-label={playing ? "Pause" : "Play"}
                onClick={() => setPlaying((v) => !v)}
              >
                {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              </button>
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full bg-white/10"
                aria-label="Next stop"
                onClick={() => goTo(1)}
              >
                <ChevronRight className="size-4" />
              </button>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
                <div className="h-full bg-white" style={{ width: `${((index + progress) / Math.max(1, scenes.length)) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
