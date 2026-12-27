"use client";

import {
  AttributionControl,
  Map as MlMap,
  Marker,
  ScaleControl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import { Compass, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { haversineKm } from "@/lib/geo";
import { estimateLabelWidth, placeLabels, type LabelCandidate } from "@/lib/maps/label-placement";
import { registerLandmarkImages } from "@/lib/maps/landmarks";
import { CountryCard } from "@/components/globe/country-card";
import { Starfield } from "@/components/globe/starfield";
import { countryCardFromLists } from "@/lib/globe/country-card";
import { countryLabelCollection } from "@/lib/globe/country-labels";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";
import { pickCountry } from "@/lib/globe/pick-country";
import { useAutoSpin } from "@/lib/globe/use-auto-spin";
import { useWorldCountries } from "@/lib/globe/use-world-countries";
import { EUROPE_VIEW, GLOBE_MIN_ZOOM, GLOBE_ZOOM, WORLD_MIN_ZOOM, mapStartView } from "@/lib/maps/globe-camera";
import { atlasMapMode, buildAtlasStyle, buildGlobeStyle, hasNightVariant, type MapMode } from "@/lib/maps/style";
import type { Vehicle } from "@/features/routing/vehicle";
import type { Country } from "@/types/domain";
import type { LngLat } from "@/types/domain";
import { configureMapLibreWorker } from "@/lib/maps/worker";
import { getMapProvider } from "@/lib/providers/maps";
import { cn } from "@/lib/utils";
import type { MapFocus } from "@/stores/explore";
import { useResolvedTheme } from "@/stores/theme";
import { VehicleIcon } from "@/components/routing/mode-icon";
import { ClusterMarker, LegLabel, PlaceMarker, RouteLegend, StayMarker, StopMarker } from "./markers";
import { dayColor, type MapPlace, type MapRoute, type MapStay, type MapTripStop } from "./types";

export interface AtlasMapProps {
  places: MapPlace[];
  selectedSlug: string | null;
  hoveredSlug?: string | null;
  tripSlugs?: Set<string>;
  onSelectPlace: (slug: string | null) => void;
  onHoverPlace?: (slug: string | null) => void;
  selectedCountry?: string | null;
  onSelectCountry?: (code: string) => void;
  mode: MapMode;
  terrain3d: boolean;
  focus: MapFocus | null;
  stops?: MapTripStop[];
  /** Where the travellers sleep. */
  stays?: MapStay[];
  routes?: MapRoute[];
  onOpenRoute?: (legKey: string) => void;
  /** Explains the route line styles in the bottom-left corner. */
  routeLegend?: boolean;
  activeDay?: number | null;
  /** Insets (px) for panels overlapping the map, used when fitting bounds. */
  padding?: { top: number; right: number; bottom: number; left: number };
  /** [west, south, east, north] the camera is framed to and kept near. Unconstrained when omitted. */
  region?: Bounds | null;
  className?: string;
  globeCountries?: (Country & { placeCount: number })[];
  liveCodes?: string[];
  onGlobeExplore?: (code: string) => void;
  /** Moving vehicle during trip playback. */
  playbackVehicle?: { lng: number; lat: number; vehicle: Vehicle } | null;
  /** Camera centre followed during trip playback. */
  follow?: { center: [number, number]; zoom?: number } | null;
  /** During playback, keep these routes bright and quiet the rest. */
  activeLegKeys?: string[] | null;
  hideLegLabels?: boolean;
  /** Stops that stay prominent during playback. Others are dimmed. */
  playbackFocusSlugs?: string[] | null;
  onReady?: () => void;
}

type Bounds = readonly [number, number, number, number];

/** Gaps between a stop and its route smaller than this are invisible at trip zooms. */
const CONNECTOR_MIN_KM = 0.15;
/** Leg labels are hidden when the leg is shorter than this on screen, so they never sit on the stop pins. */
const LEG_LABEL_MIN_PX = 96;
const gapKm = (a: LngLat, b: [number, number]) => haversineKm(a, { lng: b[0], lat: b[1] });
const COUNTRY_INTERACTION_MAX_ZOOM = 7.5;
const DEST_LABEL_ZOOM = 5.6;
const ATTRACTION_LABEL_ZOOM = 9.4;

interface MarkerItem {
  key: string;
  el: HTMLElement;
  type: "place" | "cluster";
  slug?: string;
  clusterId?: number;
  count?: number;
  lngLat: [number, number];
}

export function AtlasMap(props: AtlasMapProps) {
  const {
    places,
    selectedSlug,
    hoveredSlug,
    tripSlugs,
    onSelectPlace,
    onHoverPlace,
    selectedCountry,
    mode: requestedMode,
    terrain3d,
    focus,
    stops = [],
    stays = [],
    routes = [],
    onOpenRoute,
    routeLegend = false,
    activeDay = null,
    padding,
    region = null,
    className,
    globeCountries,
    liveCodes = [],
    onGlobeExplore,
    playbackVehicle = null,
    follow = null,
    activeLegKeys = null,
    hideLegLabels = false,
    playbackFocusSlugs = null,
    onReady,
  } = props;
  // Trip and shared-trip maps share persisted mapMode but do not pass globeCountries.
  const mode = atlasMapMode(requestedMode, globeCountries != null);
  const dark = useResolvedTheme() === "dark";
  const night = dark && hasNightVariant(mode);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerCache = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const stopCache = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const legLabelCache = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const stayCache = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const hoveredCountry = useRef<string | null>(null);
  const [styleReady, setStyleReady] = useState(0);
  const [globeReadyKey, setGlobeReadyKey] = useState<string | null>(null);
  const styleLoading = useRef(true);
  // What has been applied to the current map instance, so effects only react to real changes.
  const regionKey = region?.join(",") ?? "";
  const appliedRegion = useRef(regionKey);
  const appliedMode = useRef(mode);
  const appliedFallback = useRef(false);
  const appliedNight = useRef(night);
  const appliedFocus = useRef<number | null>(null);
  const [zoom, setZoom] = useState(EUROPE_VIEW.zoom);
  const [markerItems, setMarkerItems] = useState<MarkerItem[]>([]);
  const [stopItems, setStopItems] = useState<{ stop: MapTripStop; el: HTMLElement }[]>([]);
  const [legLabels, setLegLabels] = useState<{ route: MapRoute; el: HTMLElement; marker: Marker }[]>([]);
  const [stayItems, setStayItems] = useState<{ stay: MapStay; el: HTMLElement }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [globeFallback, setGlobeFallback] = useState(false);
  const globeTilesReady = globeReadyKey === `${mode}:${globeFallback ? "fallback" : "tiles"}`;
  const [globePick, setGlobePick] = useState<{ code: string; name: string } | null>(null);
  const world = useWorldCountries();
  const worldRef = useRef(world);
  const spin = useAutoSpin();
  const tileFails = useRef(0);

  // Keep latest props available to long-lived map listeners.
  const latest = useRef({ ...props, mode, night });
  useEffect(() => {
    latest.current = { ...props, mode, night };
    worldRef.current = world;
  });

  const provider = useMemo(() => getMapProvider(), []);
  const styleFor = (m: MapMode) => (m === "globe" ? buildGlobeStyle(globeFallback, dark) : buildAtlasStyle(provider, m, dark));
  const placeBySlug = useMemo(() => new Map(places.map((p) => [p.slug, p])), [places]);
  const placeIndex = useRef(placeBySlug);
  useEffect(() => {
    placeIndex.current = placeBySlug;
  }, [placeBySlug]);
  const [labelled, setLabelled] = useState<Set<string>>(() => new Set());

  // ── Data helpers ──────────────────────────────────────────────────────────
  const zoomBucket = Math.floor(zoom * 2) / 2;
  const stopSlugKey = stops.map((s) => s.slug).join(",");
  const placesGeoJSON = useMemo<GeoJSON.FeatureCollection>(() => {
    const pinned = new Set(tripSlugs ?? []);
    // Itinerary stops and the selected place are drawn as their own markers,
    // so they never disappear into a cluster.
    const separate = new Set([selectedSlug, ...stopSlugKey.split(",")]);
    return {
      type: "FeatureCollection",
      features: places
        .filter((p) => !separate.has(p.slug) && (p.minZoom <= zoomBucket + 0.25 || pinned.has(p.slug)))
        .map((p) => ({
          type: "Feature",
          id: p.slug,
          properties: { slug: p.slug, kind: p.kind },
          geometry: { type: "Point", coordinates: [p.coordinates.lng, p.coordinates.lat] },
        })),
    };
  }, [places, zoomBucket, selectedSlug, tripSlugs, stopSlugKey]);

  const routesGeoJSON = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: routes
        .filter((r) => r.geometry.length >= 2)
        .flatMap((r) => {
          const dim =
            (activeDay !== null && activeDay !== r.dayIndex) || (activeLegKeys !== null && !activeLegKeys.includes(r.legKey));
          const props = { color: dayColor(r.dayIndex), dim, stayLeg: r.stayLeg };
          const line = (coordinates: [number, number][], kind: "route" | "connector"): GeoJSON.Feature => ({
            type: "Feature",
            properties: { ...props, demo: kind === "route" && r.verification === "demo", connector: kind === "connector" },
            geometry: { type: "LineString", coordinates },
          });
          const features = [line(r.geometry, "route")];
          // Timetable routes run station to station; join them to the stops they belong to.
          const start = r.geometry[0];
          const end = r.geometry[r.geometry.length - 1];
          if (r.from && gapKm(r.from, start) > CONNECTOR_MIN_KM) features.push(line([[r.from.lng, r.from.lat], start], "connector"));
          if (r.to && gapKm(r.to, end) > CONNECTOR_MIN_KM) features.push(line([end, [r.to.lng, r.to.lat]], "connector"));
          return features;
        }),
    }),
    [routes, activeDay, activeLegKeys],
  );

  // ── Map lifecycle ─────────────────────────────────────────────────────────
  const syncMarkers = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.getSource("places") || !map.isSourceLoaded("places")) return;
    const features = map.querySourceFeatures("places");
    const seen = new Set<string>();
    const items: MarkerItem[] = [];
    for (const f of features as MapGeoJSONFeature[]) {
      const isCluster = Boolean(f.properties.cluster);
      const key = isCluster ? `c:${f.properties.cluster_id}` : `p:${f.properties.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      let entry = markerCache.current.get(key);
      if (!entry) {
        const el = document.createElement("div");
        const marker = new Marker({ element: el, anchor: isCluster ? "center" : "left", offset: isCluster ? [0, 0] : [-13, 0] }).setLngLat(
          coords,
        );
        entry = { marker, el };
        markerCache.current.set(key, entry);
      } else {
        entry.marker.setLngLat(coords);
      }
      if (!entry.marker.getElement().isConnected) entry.marker.addTo(map);
      items.push({
        key,
        el: entry.el,
        type: isCluster ? "cluster" : "place",
        slug: f.properties.slug as string | undefined,
        clusterId: f.properties.cluster_id as number | undefined,
        count: f.properties.point_count as number | undefined,
        lngLat: coords,
      });
    }
    for (const [key, entry] of markerCache.current) {
      if (!seen.has(key)) {
        entry.marker.remove();
        markerCache.current.delete(key);
      }
    }
    setMarkerItems((prev) => {
      const sig = (list: MarkerItem[]) =>
        list
          .map((i) => `${i.key}@${i.count ?? ""}`)
          .sort()
          .join("|");
      return sig(prev) === sig(items) ? prev : items;
    });

    const zoom = map.getZoom();
    const { selectedSlug, tripSlugs } = latest.current;
    const candidates: LabelCandidate[] = [];
    const obstacles: { x: number; y: number; radius: number }[] = [];
    const addCandidate = (place: MapPlace, lngLat: [number, number], boost = 0) => {
      const eligible =
        place.kind === "destination" ? zoom >= DEST_LABEL_ZOOM && (place.minZoom === 0 || zoom >= 7) : zoom >= ATTRACTION_LABEL_ZOOM;
      if (!eligible && !boost) return;
      const { x, y } = map.project(lngLat);
      candidates.push({
        key: place.slug,
        x,
        y,
        width: estimateLabelWidth(place.name),
        priority: boost + (tripSlugs?.has(place.slug) ? 2000 : 0) + (place.kind === "destination" ? 1000 : 0) + place.popularity,
      });
    };
    for (const item of items) {
      if (item.type === "cluster") {
        const { x, y } = map.project(item.lngLat);
        obstacles.push({ x, y, radius: 18 });
        continue;
      }
      const place = item.slug ? placeIndex.current.get(item.slug) : undefined;
      if (place) addCandidate(place, item.lngLat);
    }
    const selected = selectedSlug ? placeIndex.current.get(selectedSlug) : undefined;
    if (selected) addCandidate(selected, [selected.coordinates.lng, selected.coordinates.lat], 1e6);
    const shown = placeLabels(candidates, obstacles);
    setLabelled((prev) => (prev.size === shown.size && [...shown].every((k) => prev.has(k)) ? prev : shown));
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    let map: MlMap;
    try {
      configureMapLibreWorker();
      const start = mapStartView(latest.current.mode);
      map = new MlMap({
        container: containerRef.current,
        style: styleFor(latest.current.mode),
        center: start.center,
        zoom: start.zoom,
        ...(region ? { bounds: toLngLatBounds(region), fitBoundsOptions: { padding: framePadding(latest.current.padding) } } : {}),
        minZoom: start.minZoom,
        maxZoom: 17,
        maxPitch: 70,
        attributionControl: false,
        dragRotate: true,
        pitchWithRotate: true,
      });
    } catch (e) {
      // WebGL support is only known once MapLibre tries to create a context.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError((e as Error).message || "The map could not start (WebGL may be unavailable).");
      return;
    }
    mapRef.current = map;
    // Cached routes (Activity) tear down and re-run this effect while keeping state and refs, so
    // everything that describes "the current map" has to start over with the new instance.
    styleLoading.current = true;
    appliedMode.current = latest.current.mode;
    appliedRegion.current = regionKey;
    appliedFocus.current = null;
    // Paper grain for the illustrated style: above the canvas, below every marker.
    const grain = document.createElement("div");
    grain.className = "atlas-grain";
    map.getCanvas().after(grain);
    constrainToRegion(map, region);
    registerLandmarkImages(map);
    map.on("resize", () => constrainToRegion(map, latest.current.region ?? null));
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new ScaleControl({ maxWidth: 90, unit: "metric" }), "bottom-left");

    map.on("style.load", () => {
      if (mapRef.current !== map) return;
      styleLoading.current = false;
      if (latest.current.mode === "globe") {
        map.setMaxBounds(null);
        map.setMinZoom(GLOBE_MIN_ZOOM);
        map.jumpTo({ zoom: Math.min(map.getZoom(), GLOBE_ZOOM), pitch: 0 });
        window.setTimeout(() => {
          setGlobeReadyKey(`${latest.current.mode}:${appliedFallback.current ? "fallback" : "tiles"}`);
        }, 4000);
      }
      addOverlays(map, latest.current.mode, latest.current.liveCodes ?? [], latest.current.night);
      setStyleReady((n) => n + 1);
    });

    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setZoom(map.getZoom());
        syncMarkers();
      });
    };
    map.on("move", schedule);
    map.on("moveend", schedule);
    map.on("sourcedata", (e) => {
      if (e.sourceId === "places" && e.isSourceLoaded) schedule();
      if (e.sourceId === "blue-marble" && map.isSourceLoaded("blue-marble")) {
        setGlobeReadyKey(`${latest.current.mode}:${appliedFallback.current ? "fallback" : "tiles"}`);
      }
    });

    map.on("click", (e) => {
      // MapLibre's listener runs before React's delegated marker handlers, so check the DOM target.
      const target = e.originalEvent.target as Element | null;
      if (target?.closest(".maplibregl-marker")) return;
      const p = latest.current;
      if (p.mode === "globe") {
        const hit = worldRef.current ? pickCountry(worldRef.current, e.lngLat.lng, e.lngLat.lat) : null;
        setGlobePick(hit ? { code: hit.code, name: hit.name } : null);
        return;
      }
      if (p.selectedSlug) {
        p.onSelectPlace(null);
        return;
      }
      if (map.getZoom() > COUNTRY_INTERACTION_MAX_ZOOM || !map.getLayer("country-fill")) return;
      const [hit] = map.queryRenderedFeatures(e.point, { layers: ["country-fill"] });
      const code = hit?.properties?.code as string | undefined;
      if (code) p.onSelectCountry?.(code);
    });

    map.on("mousemove", "country-fill", (e: MapLayerMouseEvent) => {
      const code = (e.features?.[0]?.properties?.code as string | undefined) ?? null;
      const enabled = map.getZoom() <= COUNTRY_INTERACTION_MAX_ZOOM;
      if (hoveredCountry.current && hoveredCountry.current !== code) {
        map.setFeatureState({ source: "countries", id: hoveredCountry.current }, { hover: false });
      }
      hoveredCountry.current = enabled ? code : null;
      if (enabled && code) map.setFeatureState({ source: "countries", id: code }, { hover: true });
      map.getCanvas().style.cursor = enabled && code ? "pointer" : "";
    });
    map.on("mouseleave", "country-fill", () => {
      if (hoveredCountry.current) map.setFeatureState({ source: "countries", id: hoveredCountry.current }, { hover: false });
      hoveredCountry.current = null;
      map.getCanvas().style.cursor = "";
    });
    map.on("error", (e) => {
      const sourceId = (e as { sourceId?: string }).sourceId;
      if (latest.current.mode === "globe" && sourceId === "blue-marble") {
        tileFails.current += 1;
        if (tileFails.current >= 6) setGlobeFallback(true);
      }
      // Individual tile failures are recoverable; surface everything else in the console.
      if (!/tile|Failed to fetch/i.test(String(e.error?.message))) console.warn("[map]", e.error);
    });

    const markers = markerCache.current;
    const stopMarkers = stopCache.current;
    const legMarkers = legLabelCache.current;
    const stayMarkers = stayCache.current;
    return () => {
      cancelAnimationFrame(raf);
      for (const cache of [markers, stopMarkers, legMarkers, stayMarkers]) {
        for (const { marker } of cache.values()) marker.remove();
        cache.clear();
      }
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map instance is created once
  }, []);

  // Continent framing: fly to the new region, then keep the camera on it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedRegion.current === regionKey) return;
    appliedRegion.current = regionKey;
    map.setMaxBounds(null);
    map.setMinZoom(0);
    if (!region) {
      constrainToRegion(map, null);
      return;
    }
    map.fitBounds(toLngLatBounds(region), { padding: framePadding(padding), duration: 1300, essential: true });
    // "idle" rather than "moveend": a place focus may interrupt this flight, and must finish unconstrained.
    map.once("idle", () => constrainToRegion(map, latest.current.region ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to a new region
  }, [regionKey]);

  // Style mode switch.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (appliedMode.current === mode && appliedFallback.current === globeFallback && appliedNight.current === night)) return;
    appliedMode.current = mode;
    appliedFallback.current = globeFallback;
    appliedNight.current = night;
    styleLoading.current = true;
    setGlobePick(null);
    map.setStyle(styleFor(mode), { diff: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- styleFor closes over provider, globeFallback and dark
  }, [mode, provider, globeFallback, night]);

  // Globe mode: whole world, low zoom, free camera. Other modes return to flat Mercator.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    if (mode === "globe") {
      map.setMaxBounds(null);
      map.setMinZoom(GLOBE_MIN_ZOOM);
      map.jumpTo({ zoom: Math.min(map.getZoom(), GLOBE_ZOOM), pitch: 0 });
    } else {
      map.setMinZoom(WORLD_MIN_ZOOM);
      constrainToRegion(map, latest.current.region ?? null);
    }
  }, [mode, styleReady]);

  useEffect(() => {
    spin.hold(Boolean(globePick));
  }, [globePick, spin]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("world-live")) return;
    map.setFilter("world-live", ["in", ["get", "code"], ["literal", liveCodes]]);
  }, [liveCodes, styleReady]);

  useEffect(() => {
    const map = mapRef.current;
    // styleReady stays set from the previous style while a switch is in flight.
    // isStyleLoaded() stays false while tiles arrive, so it cannot gate adding labels.
    if (!map || mode !== "globe" || !styleReady || styleLoading.current || !world) return;
    const data = countryLabelCollection(world, new Set(liveCodes));
    const source = map.getSource("world-labels") as GeoJSONSource | undefined;
    if (source) {
      source.setData(data);
      return;
    }
    map.addSource("world-labels", { type: "geojson", data });
    map.addLayer({
      id: "world-label",
      type: "symbol",
      source: "world-labels",
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 1, 12, 3.5, 14],
        "text-letter-spacing": 0.04,
        "text-max-width": 8,
        "text-padding": 4,
        "text-optional": true,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: {
        "text-color": ["case", ["get", "live"], "#e8fff4", "#f7f4ec"],
        "text-halo-color": "rgba(7,11,22,0.78)",
        "text-halo-width": 1.2,
      },
    });
  }, [world, liveCodes, mode, styleReady]);

  // Slow auto-spin while the globe is idle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== "globe" || !styleReady) return;
    const onInteract = () => spin.interacted();
    map.on("mousedown", onInteract);
    map.on("touchstart", onInteract);
    map.on("wheel", onInteract);
    map.on("dragstart", onInteract);
    let raf = 0;
    const tick = () => {
      if (spin.running() && !map.isMoving()) {
        const c = map.getCenter();
        map.setCenter([c.lng + 0.06, c.lat]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      map.off("mousedown", onInteract);
      map.off("touchstart", onInteract);
      map.off("wheel", onInteract);
      map.off("dragstart", onInteract);
    };
  }, [mode, styleReady, spin]);

  // 3D terrain.
  useEffect(() => {
    const map = mapRef.current;
    // During a style switch the map rejects terrain changes; "style.load" bumps styleReady and re-runs this.
    if (!map || !styleReady || styleLoading.current) return;
    if (terrain3d && map.getSource("demTerrain")) {
      map.setTerrain({ source: "demTerrain", exaggeration: 1.35 });
      if (map.getPitch() < 30) map.easeTo({ pitch: 58, duration: 900 });
    } else {
      map.setTerrain(null);
      if (map.getPitch() > 0) map.easeTo({ pitch: 0, bearing: 0, duration: 700 });
    }
  }, [terrain3d, styleReady]);

  // The cartoon map is a flat board: no tilting or turning it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const flat = mode === "cartoon";
    if (flat) {
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.touchPitch.disable();
      map.keyboard.disableRotation();
      if (map.getPitch() > 0 || map.getBearing() !== 0) map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    } else {
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      map.touchPitch.enable();
      map.keyboard.enableRotation();
    }
  }, [mode, styleReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== "cartoon" || !styleReady) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let step = -1;
    const tick = (t: number) => {
      const next = Math.floor(t / 70) % FLOW_DASHES.length;
      if (next !== step && map.getLayer("route-flow")) {
        step = next;
        map.setPaintProperty("route-flow", "line-dasharray", FLOW_DASHES[step]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, styleReady]);

  // Push data into sources whenever it (or the style) changes.
  useEffect(() => {
    const src = mapRef.current?.getSource<GeoJSONSource>("places");
    src?.setData(placesGeoJSON);
  }, [placesGeoJSON, styleReady]);

  useEffect(() => {
    const src = mapRef.current?.getSource<GeoJSONSource>("trip-routes");
    src?.setData(routesGeoJSON);
  }, [routesGeoJSON, styleReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("country-dim")) return;
    const code = selectedCountry ?? "";
    // Nothing is dimmed until a country is selected.
    map.setFilter("country-dim", code ? ["!=", ["get", "code"], code] : ["==", ["get", "code"], "__none__"]);
    map.setFilter("country-selected", ["==", ["get", "code"], code]);
  }, [selectedCountry, styleReady]);

  // Trip stop markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cache = stopCache.current;
    const keep = new Set(stops.map((s) => s.id));
    for (const [id, entry] of cache) {
      if (!keep.has(id)) {
        entry.marker.remove();
        cache.delete(id);
      }
    }
    const items = stops.map((stop) => {
      let entry = cache.get(stop.id);
      if (!entry) {
        const el = document.createElement("div");
        el.style.zIndex = "4";
        // Pins point at the place with their tip.
        const marker = new Marker({ element: el, anchor: "bottom" }).setLngLat([stop.coordinates.lng, stop.coordinates.lat]).addTo(map);
        entry = { marker, el };
        cache.set(stop.id, entry);
      } else {
        entry.marker.setLngLat([stop.coordinates.lng, stop.coordinates.lat]);
      }
      return { stop, el: entry.el };
    });
    setStopItems(items);
  }, [stops]);

  // Stay markers sit just under the place, so a stop pin at the same town stays readable.
  const stayKey = stays.map((s) => `${s.slug}:${s.nights.join("-")}`).join(",");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cache = stayCache.current;
    const keep = new Set(stays.map((s) => s.slug));
    for (const [slug, entry] of cache) {
      if (!keep.has(slug)) {
        entry.marker.remove();
        cache.delete(slug);
      }
    }
    const items = stays.map((stay) => {
      let entry = cache.get(stay.slug);
      if (!entry) {
        const el = document.createElement("div");
        el.style.zIndex = "2";
        entry = { marker: new Marker({ element: el, anchor: "top", offset: [0, 2] }), el };
        cache.set(stay.slug, entry);
      }
      entry.marker.setLngLat([stay.coordinates.lng, stay.coordinates.lat]).addTo(map);
      return { stay, el: entry.el };
    });
    setStayItems(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stays is rebuilt by callers; stayKey captures its contents
  }, [stayKey]);

  // Travel time labels, one per leg, at the middle of its route.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cache = legLabelCache.current;
    const keep = new Set(routes.map((r) => r.id + r.dayIndex));
    for (const [id, entry] of cache) {
      if (!keep.has(id)) {
        entry.marker.remove();
        cache.delete(id);
      }
    }
    const items = routes
      .filter((r) => r.geometry.length >= 2)
      .map((route) => {
        const id = route.id + route.dayIndex;
        let entry = cache.get(id);
        if (!entry) {
          const el = document.createElement("div");
          el.style.zIndex = "3";
          entry = { marker: new Marker({ element: el }), el };
          cache.set(id, entry);
        }
        entry.marker.setLngLat(midpoint(route.geometry)).addTo(map);
        return { route, el: entry.el, marker: entry.marker };
      });
    setLegLabels(items);
  }, [routes]);

  // Selected place marker (outside the clustered source).
  // This component is client-only (loaded with ssr: false), so the DOM is available here.
  const [selectedEl] = useState(() => {
    const el = document.createElement("div");
    el.style.zIndex = "5";
    return el;
  });
  const selectedMarker = useRef<Marker | null>(null);
  const [vehicleEl] = useState(() => {
    const el = document.createElement("div");
    el.style.zIndex = "6";
    return el;
  });
  const vehicleMarker = useRef<Marker | null>(null);
  const selectedIsStop = stops.some((s) => s.slug === selectedSlug);
  const selectedPlace = selectedSlug && !selectedIsStop ? placeBySlug.get(selectedSlug) : undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!selectedPlace) {
      selectedMarker.current?.remove();
      return;
    }
    selectedMarker.current ??= new Marker({ element: selectedEl, anchor: "left", offset: [-13, 0] });
    selectedMarker.current.setLngLat([selectedPlace.coordinates.lng, selectedPlace.coordinates.lat]).addTo(map);
  }, [selectedPlace, selectedEl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!playbackVehicle) {
      vehicleMarker.current?.remove();
      return;
    }
    vehicleMarker.current ??= new Marker({ element: vehicleEl, anchor: "center" });
    vehicleMarker.current.setLngLat([playbackVehicle.lng, playbackVehicle.lat]).addTo(map);
  }, [playbackVehicle, vehicleEl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !follow || !styleReady) return;
    const targetZoom = follow.zoom ?? Math.max(map.getZoom(), 12);
    const zoom = map.getZoom();
    const nextZoom = zoom + Math.max(-0.07, Math.min(0.07, targetZoom - zoom));
    map.jumpTo({
      center: follow.center,
      zoom: nextZoom,
      padding: padding ?? { top: 80, right: 40, bottom: 200, left: 40 },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow is rebuilt every playback frame
  }, [follow?.center[0], follow?.center[1], follow?.zoom, styleReady]);

  useEffect(() => {
    if (styleReady) onReady?.();
  }, [styleReady, onReady]);

  // Camera focus requests.
  // Requests made before the map exists are applied once it's ready.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus || !styleReady || appliedFocus.current === focus.key) return;
    appliedFocus.current = focus.key;
    const pad = padding ?? { top: 80, right: 80, bottom: 80, left: 80 };
    const duration = focus.duration ?? 1400;
    if (focus.kind === "bounds") {
      map.fitBounds(focus.bounds, { padding: pad, maxZoom: focus.maxZoom ?? 11, duration, essential: true });
    } else {
      map.flyTo({ center: focus.center, zoom: focus.zoom, padding: pad, duration, essential: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to new focus requests
  }, [focus?.key, styleReady]);

  const zoomToCluster = async (clusterId: number, lngLat: [number, number]) => {
    const map = mapRef.current;
    const src = map?.getSource<GeoJSONSource>("places");
    if (!map || !src) return;
    const z = await src.getClusterExpansionZoom(clusterId);
    map.easeTo({ center: lngLat, zoom: Math.min(z + 0.3, 14), duration: 700 });
  };

  return (
    <div
      className={cn(
        "relative h-full w-full touch-none overflow-hidden",
        mode === "globe"
          ? "bg-[#070b16] [&_.maplibregl-marker]:hidden"
          : mode === "illustrated"
            ? "atlas-illustrated theme-light bg-[#215D66]"
            : mode === "cartoon"
              ? "atlas-cartoon theme-light bg-[#7CCBE6]"
              : "bg-[var(--map-boot)]",
        className,
      )}
    >
      {mode === "globe" && <Starfield />}
      {mode === "globe" && !globeFallback && (!styleReady || !globeTilesReady) && (
        // eslint-disable-next-line @next/next/no-img-element -- static globe still shown until NASA tiles arrive
        <img
          src={LANDING_STILL_SRC}
          alt=""
          className="pointer-events-none absolute left-1/2 top-1/2 z-[1] size-[min(62vh,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full"
        />
      )}
      {/* MapLibre's unlayered CSS sets position: relative on this node, so size it explicitly. */}
      <div
        ref={containerRef}
        className={cn(
          "relative z-[1] h-full w-full",
          mode === "globe" && !globeFallback && (!styleReady || !globeTilesReady) && "opacity-0",
        )}
        aria-label="Interactive map"
        role="region"
      />
      {mode === "globe" && globePick && globeCountries && (
        <div className="absolute bottom-28 left-1/2 z-10 -translate-x-1/2">
          <CountryCard
            card={countryCardFromLists(
              globePick.code,
              globePick.name,
              globeCountries,
              places.map((p) => {
                const extra = p as MapPlace & { countryCode?: string; thumbUrl?: string };
                return {
                  countryCode: extra.countryCode ?? "",
                  popularity: extra.popularity,
                  name: extra.name,
                  media: extra.thumbUrl ? [{ thumbUrl: extra.thumbUrl }] : [],
                };
              }),
            )}
            onExplore={(code) => {
              setGlobePick(null);
              onGlobeExplore?.(code);
            }}
            onClose={() => setGlobePick(null)}
          />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 grid place-items-center p-8 text-center">
          <div className="panel max-w-sm p-6">
            <p className="font-display text-xl text-pine">The map couldn’t load</p>
            <p className="mt-2 text-[13px] text-muted">{error}</p>
          </div>
        </div>
      )}

      {markerItems.map((item) => {
        if (item.type === "cluster") {
          return createPortal(
            <ClusterMarker count={item.count ?? 0} onClick={() => zoomToCluster(item.clusterId!, item.lngLat)} />,
            item.el,
            item.key,
          );
        }
        const place = item.slug ? placeBySlug.get(item.slug) : undefined;
        if (!place) return null;
        return createPortal(
          <PlaceMarker
            name={place.name}
            kind={place.kind}
            category={place.category}
            settlementType={place.settlementType}
            selected={selectedSlug === place.slug}
            hovered={hoveredSlug === place.slug}
            inTrip={Boolean(tripSlugs?.has(place.slug))}
            showLabel={labelled.has(place.slug)}
            onClick={() => onSelectPlace(place.slug)}
            onHover={(v) => onHoverPlace?.(v ? place.slug : null)}
          />,
          item.el,
          item.key,
        );
      })}

      {selectedPlace &&
        createPortal(
          <PlaceMarker
            name={selectedPlace.name}
            kind={selectedPlace.kind}
            category={selectedPlace.category}
            settlementType={selectedPlace.settlementType}
            selected
            hovered={false}
            inTrip={Boolean(tripSlugs?.has(selectedPlace.slug))}
            showLabel
            onClick={() => undefined}
            onHover={() => undefined}
          />,
          selectedEl,
          "selected",
        )}

      {playbackVehicle &&
        createPortal(
          <div className="grid size-11 place-items-center rounded-full bg-pine text-paper shadow-lg ring-2 ring-paper">
            <VehicleIcon vehicle={playbackVehicle.vehicle} className="size-5" />
          </div>,
          vehicleEl,
        )}

      {stopItems.map(({ stop, el }) =>
        createPortal(
          <StopMarker
            order={stop.order}
            dayIndex={stop.dayIndex}
            name={stop.name}
            category={stop.category}
            settlementType={stop.settlementType}
            active={selectedSlug === stop.slug || Boolean(playbackFocusSlugs?.includes(stop.slug))}
            dim={playbackFocusSlugs != null && !playbackFocusSlugs.includes(stop.slug)}
            onClick={() => onSelectPlace(stop.slug)}
          />,
          el,
          stop.id,
        ),
      )}

      {stayItems.map(({ stay, el }) =>
        createPortal(<StayMarker name={stay.name} nights={stay.nights} chosen={stay.chosen} />, el, `stay:${stay.slug}`),
      )}

      {!hideLegLabels &&
        legLabels.map(({ route, el }) => {
          const visible = screenLengthPx(route.geometry, zoom) >= LEG_LABEL_MIN_PX;
          return createPortal(
            <LegLabel
              vehicle={route.vehicle}
              durationMin={route.durationMin}
              estimate={route.verification === "demo"}
              color={dayColor(route.dayIndex)}
              hidden={!visible}
              dim={activeDay !== null && activeDay !== route.dayIndex}
              solid={mode === "cartoon"}
              onClick={onOpenRoute ? () => onOpenRoute(route.legKey) : undefined}
            />,
            el,
            route.id + route.dayIndex,
          );
        })}

      {routeLegend && routes.length > 0 && <RouteLegend kinds={legendKinds(routesGeoJSON)} />}

      <MapZoomControls map={mapRef} />
    </div>
  );
}

function MapZoomControls({ map }: { map: React.RefObject<MlMap | null> }) {
  const btn = "grid size-9 place-items-center text-ink/75 transition-colors hover:bg-sage-50 hover:text-pine [&_svg]:size-4";
  return (
    <div className="floating absolute bottom-9 right-3 z-10 flex flex-col overflow-hidden rounded-[11px] max-md:bottom-auto max-md:right-3 max-md:top-[158px]">
      <button type="button" aria-label="Zoom in" className={btn} onClick={() => map.current?.zoomIn()}>
        <Plus />
      </button>
      <span className="h-px bg-line" />
      <button type="button" aria-label="Zoom out" className={btn} onClick={() => map.current?.zoomOut()}>
        <Minus />
      </button>
      <span className="h-px bg-line" />
      <button
        type="button"
        aria-label="Reset bearing and pitch"
        className={btn}
        onClick={() => map.current?.easeTo({ bearing: 0, pitch: map.current.getTerrain() ? 58 : 0 })}
      >
        <Compass />
      </button>
    </div>
  );
}

/** The point halfway along a line, by distance. */
function midpoint(line: [number, number][]): [number, number] {
  const seg = line.slice(1).map((p, i) => gapKm({ lng: line[i][0], lat: line[i][1] }, p));
  let rest = seg.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < seg.length; i++) {
    if (rest <= seg[i] && seg[i] > 0) {
      const t = rest / seg[i];
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
    }
    rest -= seg[i];
  }
  return line[Math.floor(line.length / 2)];
}

/** Straight-line length of a route between its ends, in screen pixels at `zoom` (Web Mercator, 512 px tiles). */
function screenLengthPx(line: [number, number][], zoom: number) {
  const [a, b] = [line[0], line[line.length - 1]];
  const metresPerPx = (40_075_016.686 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180)) / (512 * 2 ** zoom);
  return (gapKm({ lng: a[0], lat: a[1] }, b) * 1000) / metresPerPx;
}

function legendKinds(fc: GeoJSON.FeatureCollection) {
  const p = fc.features.map((f) => f.properties ?? {});
  return {
    live: p.some((x) => !x.connector && !x.demo),
    estimate: p.some((x) => x.demo),
    connector: p.some((x) => x.connector),
  };
}

const toLngLatBounds = (b: Bounds): [[number, number], [number, number]] => [
  [b[0], b[1]],
  [b[2], b[3]],
];

/** Fits whole continents with a lighter inset than place focus, so they fill the screen. */
const framePadding = (p: AtlasMapProps["padding"]) =>
  p ? { top: Math.min(p.top, 110), right: Math.min(p.right, 40), bottom: Math.min(p.bottom, 40), left: Math.min(p.left, 40) } : 30;

/** Limits zooming out and panning to a margin around the region. The whole world stays unconstrained. */
function constrainToRegion(map: MlMap, region: Bounds | null) {
  if (!region || region[2] - region[0] >= 300) {
    map.setMaxBounds(null);
    map.setMinZoom(WORLD_MIN_ZOOM);
    return;
  }
  const [w, s, e, n] = region;
  const dx = (e - w) * 0.3;
  const dy = (n - s) * 0.3;
  const fit = map.cameraForBounds(toLngLatBounds(region), { padding: 0 })?.zoom ?? WORLD_MIN_ZOOM;
  map.setMinZoom(Math.max(WORLD_MIN_ZOOM, fit - 0.8));
  map.setMaxBounds([
    [Math.max(-180, w - dx), Math.max(-85, s - dy)],
    [Math.min(180, e + dx), Math.min(85, n + dy)],
  ]);
}

/** Adds ATLAS overlay sources/layers. Called after every style (re)load. */
/** One cycle of a dash sliding along the line (the MapLibre "ant path" sequence). */
const FLOW_DASHES: number[][] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

function addOverlays(map: MlMap, mode: MapMode, liveCodes: string[] = [], night = false) {
  const cartoon = mode === "cartoon";
  const beforeLabels = map.getLayer("label-water-line") ? "label-water-line" : undefined;

  if (mode === "globe" && !map.getSource("world")) {
    map.addSource("world", { type: "geojson", data: "/data/world-countries.geojson", promoteId: "code" });
    map.addLayer({ id: "world-line", type: "line", source: "world", paint: { "line-color": "#f3d5d8", "line-opacity": 0.55, "line-width": 0.8 } });
    map.addLayer({
      id: "world-live",
      type: "line",
      source: "world",
      filter: ["in", ["get", "code"], ["literal", liveCodes]],
      paint: { "line-color": "#9dffd0", "line-opacity": 0.95, "line-width": 1.6 },
    });
  }

  if (!map.getSource("countries")) {
    map.addSource("countries", { type: "geojson", data: "/data/europe-countries.geojson", promoteId: "code" });
  }
  map.addLayer(
    {
      id: "country-fill",
      type: "fill",
      source: "countries",
      paint: {
        "fill-color": night ? "#9cc4a6" : "#425C49",
        "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], night ? 0.06 : 0.07, 0],
      },
    },
    beforeLabels,
  );
  map.addLayer(
    {
      id: "country-dim",
      type: "fill",
      source: "countries",
      filter: ["==", ["get", "code"], "__none__"],
      paint: {
        "fill-color": night ? "#070b09" : "#F7F6F0",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, night ? 0.55 : 0.5, 9, night ? 0.3 : 0.25],
      },
    },
    beforeLabels,
  );
  map.addLayer(
    {
      id: "country-selected",
      type: "line",
      source: "countries",
      filter: ["==", ["get", "code"], "__none__"],
      layout: { "line-join": "round" },
      paint: {
        "line-color": night ? "#d9b97f" : "#425C49",
        "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.4, 9, 2.4],
        "line-opacity": 0.85,
      },
    },
    beforeLabels,
  );

  map.addSource("places", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 10,
  });
  // Invisible layer so the clustered source is tiled and queryable; markers are DOM elements.
  map.addLayer({ id: "places-index", type: "circle", source: "places", paint: { "circle-radius": 0, "circle-opacity": 0 } });

  map.addSource("trip-routes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "route-connector",
    type: "line",
    source: "trip-routes",
    filter: ["get", "connector"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2.2, 12, 3.6],
      "line-dasharray": [0, 1.9],
      "line-opacity": ["case", ["get", "dim"], 0.3, 0.9],
    },
  });
  map.addLayer({
    id: "route-casing",
    type: "line",
    source: "trip-routes",
    filter: ["!", ["get", "connector"]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": night ? "#0a0f0c" : "#FFFDF8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, cartoon ? 8 : 5.5, 12, cartoon ? 13 : 9.5],
      "line-opacity": ["case", ["get", "dim"], 0.4, 0.95],
    },
  });
  map.addLayer({
    id: "route-live",
    type: "line",
    source: "trip-routes",
    filter: ["all", ["!", ["get", "demo"]], ["!", ["get", "connector"]]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["get", "color"],
      // Journeys to and from the night's stay are thinner and lighter than the day's sightseeing legs.
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        ["case", ["get", "stayLeg"], 2, cartoon ? 4.5 : 3],
        12,
        ["case", ["get", "stayLeg"], 3.6, cartoon ? 7.5 : 5.5],
      ],
      "line-opacity": ["case", ["get", "dim"], 0.3, ["get", "stayLeg"], 0.6, 1],
    },
  });
  map.addLayer({
    id: "route-demo",
    type: "line",
    source: "trip-routes",
    filter: ["get", "demo"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        ["case", ["get", "stayLeg"], 2, 2.8],
        12,
        ["case", ["get", "stayLeg"], 3.4, 5],
      ],
      "line-dasharray": [1.6, 1.4],
      "line-opacity": ["case", ["get", "dim"], 0.3, ["get", "stayLeg"], 0.6, 0.95],
    },
  });
  if (cartoon) {
    // Marching dashes over live legs; the dash pattern is stepped by an effect while this mode is shown.
    map.addLayer({
      id: "route-flow",
      type: "line",
      source: "trip-routes",
      filter: ["all", ["!", ["get", "demo"]], ["!", ["get", "connector"]], ["!", ["get", "stayLeg"]]],
      layout: { "line-join": "round", "line-cap": "butt" },
      paint: {
        "line-color": "#FFFFFF",
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.6, 12, 2.6],
        "line-dasharray": FLOW_DASHES[0],
        "line-opacity": ["case", ["get", "dim"], 0, 0.85],
      },
    });
  }
}
