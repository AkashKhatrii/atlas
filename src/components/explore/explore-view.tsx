"use client";

import { Eye, EyeOff, Route } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { DestinationPanel } from "@/components/destinations/destination-panel";
import { AtlasMapLazy } from "@/components/map/atlas-map-lazy";
import { ContinentPicker } from "@/components/map/continent-picker";
import { MapModeSwitch } from "@/components/map/map-mode-switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useCountries, usePlaceIndex, usePlaces } from "@/features/destinations/hooks";
import { isOpenDataSlug, type PlaceSummary } from "@/features/destinations/summary";
import { useTrips } from "@/features/itineraries/hooks";
import { tripSlugs } from "@/features/itineraries/operations";
import { useTripMapData } from "@/features/itineraries/use-trip-map-data";
import { useTripRoutes } from "@/features/routing/hooks";
import { useIsDesktop } from "@/hooks/use-media-query";
import { boundsOf, countryFrame, type BBox } from "@/lib/geo";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";
import { continentById, continentFor, CURATED_CONTINENTS } from "@/lib/maps/continents";
import { MAP_BOOT_ATTR } from "@/lib/maps/map-boot";
import { mapModeAfterExploreFocus } from "@/lib/maps/style";
import { cn } from "@/lib/utils";
import { useExploreHydrated, useExploreStore } from "@/stores/explore";
import { usePreferences } from "@/stores/preferences";
import type { Category, Country } from "@/types/domain";
import { CategoryFilters } from "./category-filters";
import { CountryPanel } from "./country-panel";
import { SearchBox } from "./search-box";
import { TravelBar } from "./travel-bar";

export function ExploreView() {
  const desktop = useIsDesktop();
  const search = useSearchParams();
  const { data: places = [], isError: placesError } = usePlaces();
  const { data: countries = [] } = useCountries();
  const s = useExploreStore();
  const hydrated = useExploreHydrated();
  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.setAttribute(MAP_BOOT_ATTR, s.mapMode);
  }, [hydrated, s.mapMode]);
  const { activeTripId } = usePreferences();
  const { data: trips = [] } = useTrips();
  const trip = trips.find((t) => t.id === activeTripId) ?? trips[0];
  const placeIndex = usePlaceIndex([...(trip ? tripSlugs(trip) : []), s.selectedSlug]);
  const selectedOpenData = isOpenDataSlug(s.selectedSlug) ? placeIndex.get(s.selectedSlug) : undefined;
  const [showTrip, setShowTrip] = useState(true);
  const { legs, stays } = useTripRoutes(showTrip ? trip : null, placeIndex);
  const overlay = useTripMapData(showTrip ? trip : null, legs, placeIndex, stays);

  const visiblePlaces = useMemo(() => {
    const list = s.categories.length ? places.filter((p) => s.categories.includes(p.category)) : places;
    // An open-data place isn't in the catalogue, so add it while it's selected.
    return selectedOpenData ? [...list, selectedOpenData] : list;
  }, [places, s.categories, selectedOpenData]);
  const counts = useMemo(() => {
    const c: Partial<Record<Category, number>> = {};
    for (const p of places) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [places]);
  const country = countries.find((c) => c.code === s.selectedCountry) ?? null;
  const panelWidth = s.selectedSlug ? 420 : country ? 380 : 0;
  const padding = desktop
    ? { top: 130, right: panelWidth ? panelWidth + 40 : 60, bottom: 60, left: 60 }
    : { top: 140, right: 30, bottom: s.selectedSlug || country ? Math.round(window.innerHeight * 0.58) + 20 : 90, left: 30 };

  const region = continentById(s.continent);
  /** Places outside the chosen continent would be clamped out of view, so follow them. */
  const followTo = (lng: number, lat: number) => {
    const next = continentFor(lng, lat, s.continent);
    if (next !== s.continent) s.setContinent(next);
  };

  const leaveGlobeForExplore = () => {
    const { mapMode, setMapMode } = useExploreStore.getState();
    const next = mapModeAfterExploreFocus(mapMode);
    if (next !== mapMode) setMapMode(next);
  };

  const focusPlace = (p: Pick<PlaceSummary, "coordinates" | "kind">) => {
    leaveGlobeForExplore();
    followTo(p.coordinates.lng, p.coordinates.lat);
    s.focusOn({ kind: "point", center: [p.coordinates.lng, p.coordinates.lat], zoom: p.kind === "attraction" ? 11.2 : 10 });
  };

  const selectPlace = (p: PlaceSummary) => {
    s.selectPlace(p.slug);
    focusPlace(p);
  };

  const selectCountry = (c: Pick<Country, "code" | "bbox">) => {
    leaveGlobeForExplore();
    s.selectPlace(null);
    const [w, south, e, n] = countryFrame(
      c.bbox as BBox,
      places.filter((p) => p.countryCode === c.code).map((p) => p.coordinates),
    );
    followTo((w + e) / 2, (south + n) / 2);
    s.selectCountry(c.code);
    s.focusOn({
      kind: "bounds",
      bounds: [
        [w, south],
        [e, n],
      ],
      maxZoom: 8,
    });
  };

  // Deep links: /explore?place=lauterbrunnen, ?place=wd-q1201304 or ?country=CH
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!search.get("place") && !search.get("country")) return;
    const leaveIfHydrated = () => leaveGlobeForExplore();
    if (useExploreStore.persist.hasHydrated()) leaveIfHydrated();
    return useExploreStore.persist.onFinishHydration(leaveIfHydrated);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- leave Globe as soon as a framing link is present
  }, [search]);
  useEffect(() => {
    if (deepLinked.current) return;
    const slug = search.get("place");
    const code = search.get("country");
    if (slug) {
      if (isOpenDataSlug(slug) && s.selectedSlug !== slug) s.selectPlace(slug);
      const p = placeIndex.get(slug);
      if (p) {
        deepLinked.current = true;
        s.selectPlace(slug);
        focusPlace(p);
      }
    } else if (code) {
      const c = countries.find((x) => x.code === code.toUpperCase());
      // A live country is framed on its places, so wait for them.
      if (c && (c.status !== "live" || places.length)) {
        deepLinked.current = true;
        selectCountry(c);
      }
    } else {
      deepLinked.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once data is available
  }, [placeIndex, countries.length, places.length]);

  /** "Travel": frame the country, show every place in it, and list them to pick from. */
  const travelTo = (c: Country) => {
    s.clearCategories();
    selectCountry(c);
  };

  const showTripOnMap = () => {
    const b = boundsOf(overlay.stops.map((x) => x.coordinates));
    if (b) s.focusOn({ kind: "bounds", bounds: b, maxZoom: 9 });
  };

  return (
    <div className="relative h-full w-full">
      {hydrated ? (
        <AtlasMapLazy
          places={visiblePlaces}
          selectedSlug={s.selectedSlug}
          hoveredSlug={s.hoveredSlug}
          tripSlugs={overlay.slugs}
          onSelectPlace={(slug) => s.selectPlace(slug)}
          onHoverPlace={s.hoverPlace}
          selectedCountry={s.selectedCountry}
          onSelectCountry={(code) => {
            const c = countries.find((x) => x.code === code);
            if (c) selectCountry(c);
          }}
          mode={s.mapMode}
          terrain3d={s.terrain3d}
          focus={s.focus}
          stops={overlay.stops}
          stays={overlay.stays}
          routes={overlay.routes}
          padding={padding}
          region={s.mapMode === "globe" ? null : region.bounds}
          globeCountries={countries}
          liveCodes={countries.filter((c) => c.status === "live").map((c) => c.code)}
          onGlobeExplore={(code) => {
            const c = countries.find((x) => x.code === code);
            if (!c) return;
            leaveGlobeForExplore();
            selectCountry(c);
          }}
        />
      ) : (
        <div className="atlas-map-boot relative grid h-full w-full place-items-center bg-[var(--map-boot)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- static globe still shown before WebGL */}
          <img
            src={LANDING_STILL_SRC}
            alt=""
            className="atlas-map-boot-still pointer-events-none absolute left-1/2 top-1/2 size-[min(62vh,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full"
          />
          <p className="eyebrow animate-pulse">Drawing the map…</p>
        </div>
      )}

      {/* Top controls */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col gap-2 md:inset-x-4 md:top-4">
        <div className="flex items-start gap-2">
          <SearchBox className="pointer-events-auto w-full md:w-[360px]" onSelectPlace={selectPlace} onSelectCountry={selectCountry} />
          <div
            className={cn(
              "pointer-events-auto ml-auto hidden items-center gap-2 transition-[margin] md:flex",
              panelWidth && "md:mr-[436px]",
            )}
          >
            <ContinentPicker />
            <MapModeSwitch />
          </div>
        </div>
        <div className={cn("pointer-events-auto max-w-full transition-[margin]", panelWidth && "md:mr-[436px]")}>
          <CategoryFilters selected={s.categories} onToggle={s.toggleCategory} onClear={s.clearCategories} counts={counts} />
        </div>
        <div className="pointer-events-auto flex w-fit max-w-full items-center gap-2 md:hidden">
          <MapModeSwitch className="w-fit" />
          <ContinentPicker />
        </div>
      </div>

      {placesError && (
        <div role="alert" className="panel absolute left-1/2 top-28 z-10 -translate-x-1/2 px-4 py-3 text-[13px] text-danger">
          Destinations couldn’t be loaded. Check your connection and refresh.
        </div>
      )}

      {/* Plan by country, centred over the visible map, beside or above the active trip chip */}
      <div
        className={cn(
          "@container pointer-events-none absolute inset-x-3 bottom-[72px] z-10 flex flex-col items-center gap-2 md:inset-x-4 md:bottom-9",
          !trip && "max-md:bottom-[124px]",
          panelWidth && "md:right-[436px]",
          (s.selectedSlug || country) && "max-md:hidden",
        )}
      >
        {!CURATED_CONTINENTS.has(region.id) && !s.selectedSlug && (
          <p className="floating w-max max-w-full rounded-xl px-3.5 py-2 text-center text-[12.5px] text-muted">
            ATLAS hasn’t curated places in {region.name} yet. Search still finds places here, from Wikipedia and Wikidata.
          </p>
        )}
        {/* Sized by the visible map, not the viewport: too narrow and the bar would shrink to nothing beside the chip, so it stacks.
            Side by side, the outer columns share what's left, so the bar stays centred until it has to shrink to clear the chip. */}
        <div className="flex w-full flex-col-reverse gap-3 @2xl:grid @2xl:grid-cols-[1fr_minmax(0,460px)_1fr] @2xl:items-end">
          {trip && (
            <div className="floating pointer-events-auto flex w-fit items-center gap-1 whitespace-nowrap rounded-xl p-1 pl-3 @2xl:col-start-1 @2xl:row-start-1">
              <Route className="size-4 text-forest" />
              <button type="button" onClick={showTripOnMap} className="px-1.5 text-left">
                <span className="block text-[12.5px] font-bold leading-tight text-pine">{trip.name}</span>
                <span className="block text-[11px] leading-tight text-muted">
                  {trip.days.length} days · {overlay.stops.length || trip.days.reduce((n, d) => n + d.stops.length, 0)} stops
                </span>
              </button>
              <Tooltip content={showTrip ? "Hide trip on map" : "Show trip on map"}>
                <button
                  type="button"
                  aria-label={showTrip ? "Hide trip on map" : "Show trip on map"}
                  onClick={() => setShowTrip((v) => !v)}
                  className="grid size-8 place-items-center rounded-lg text-muted hover:bg-sage-50 hover:text-pine"
                >
                  {showTrip ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                </button>
              </Tooltip>
              <Link href={`/trips/${trip.id}`} className="rounded-lg bg-pine px-3 py-1.5 text-[12px] font-bold text-paper hover:bg-forest">
                Plan
              </Link>
            </div>
          )}
          <TravelBar
            countries={countries}
            onTravel={travelTo}
            className="pointer-events-auto w-full max-w-[460px] self-center @2xl:col-start-2 @2xl:row-start-1"
          />
        </div>
      </div>

      <CountryPanel
        country={s.selectedSlug ? null : country}
        places={places}
        categories={s.categories}
        onClose={() => s.selectCountry(null)}
        onSelectPlace={selectPlace}
        onHoverPlace={s.hoverPlace}
      />
      <DestinationPanel slug={s.selectedSlug} onClose={() => s.selectPlace(null)} onSelectRelated={selectPlace} />
    </div>
  );
}
