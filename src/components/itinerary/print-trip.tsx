"use client";

import { ArrowLeft, BedDouble, CalendarDays, Clock, LoaderCircle, MapPin, Printer, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TripCostSummary } from "@/components/budget/trip-cost-summary";
import { ItineraryDocument } from "@/components/itinerary/itinerary-document";
import { RouteSketch, type SketchPoint } from "@/components/itinerary/route-sketch";
import { AtlasMark } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { useTripBudget } from "@/features/budget/hooks";
import { usePlaceIndex } from "@/features/destinations/hooks";
import type { PlaceSummary } from "@/features/destinations/summary";
import { useTrip } from "@/features/itineraries/hooks";
import { dayDate, tripSlugs } from "@/features/itineraries/operations";
import type { NightStay, Trip } from "@/features/itineraries/types";
import { useTripRoutes } from "@/features/routing/hooks";
import { formatDistance, formatDuration } from "@/lib/units";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";

const fmtDate = (iso: string, year = true) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });

/** Wikimedia thumbnails are 500 px; the cover asks for a standard larger rendition of the same file. */
const coverUrl = (thumb: string) => thumb.replace(/\/\d+px-/, "/1280px-");

interface BaseRun {
  place: PlaceSummary;
  nights: number;
  firstDay: number;
}

/** Consecutive nights in the same place, in visiting order. */
function baseRuns(stays: (NightStay | null)[], places: Map<string, PlaceSummary>): BaseRun[] {
  const runs: BaseRun[] = [];
  stays.forEach((s, i) => {
    const place = s ? places.get(s.slug) : undefined;
    if (!place) return;
    const last = runs.at(-1);
    if (last && last.place.slug === place.slug) last.nights++;
    else runs.push({ place, nights: 1, firstDay: i });
  });
  return runs;
}

/** A printable, day-by-day itinerary; the browser's print dialog saves it as PDF. */
export function PrintTrip({ tripId }: { tripId: string }) {
  const { data: trip, isLoading } = useTrip(tripId);
  const places = usePlaceIndex(trip ? tripSlugs(trip) : []);
  const { legs, stays, routeMap, totals, isRouting } = useTripRoutes(trip, places);
  const { budget, isLoading: budgetLoading } = useTripBudget(trip, routeMap, stays);
  const prefs = usePreferences();
  // Print on paper colours even when the app is in dark mode.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const on = () => setPrinting(true);
    const off = () => setPrinting(false);
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    return () => {
      window.removeEventListener("beforeprint", on);
      window.removeEventListener("afterprint", off);
    };
  }, []);

  const runs = useMemo(() => baseRuns(stays, places), [stays, places]);

  if (isLoading) {
    return (
      <div className="grid h-dvh place-items-center text-muted">
        <LoaderCircle className="size-5 animate-spin" aria-label="Loading trip" />
      </div>
    );
  }
  if (!trip) {
    return (
      <div className="grid h-dvh place-items-center p-6 text-center">
        <div>
          <p className="font-display text-3xl text-pine">Trip not found</p>
          <Button asChild className="mt-5">
            <Link href="/trips">Back to My Trips</Link>
          </Button>
        </div>
      </div>
    );
  }

  const end = trip.startDate ? dayDate(trip, trip.days.length - 1) : null;
  const stopCount = trip.days.reduce((n, d) => n + d.stops.length, 0);
  const cover = [runs[0]?.place, ...trip.days.flatMap((d) => d.stops.map((s) => places.get(s.placeSlug)))].find((p) => p?.thumbUrl);
  const countries = [...new Set([...places.values()].filter((p) => tripSlugs(trip).includes(p.slug)).map((p) => p.countryCode))];

  return (
    <div className={cn("h-dvh overflow-y-auto bg-paper-deep scroll-thin print:h-auto print:overflow-visible print:bg-white", printing && "theme-light")}>
      <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper/90 px-5 py-3 backdrop-blur print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft /> Back to planner
          </Link>
        </Button>
        <span className="ml-auto hidden text-[12px] text-muted sm:inline">
          {isRouting ? "Finishing travel times…" : "Choose “Save as PDF” in the print dialog for a file."}
        </span>
        <Button variant="primary" size="sm" onClick={() => window.print()} disabled={isRouting}>
          <Printer /> Print
        </Button>
      </div>

      <article className="mx-auto max-w-3xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">
        <header className="relative isolate overflow-hidden rounded-3xl bg-pine text-paper shadow-panel print:rounded-2xl print:shadow-none">
          {cover?.thumbUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- external Wikimedia rendition; next/image adds nothing in print
            <img src={coverUrl(cover.thumbUrl)} alt="" className="absolute inset-0 -z-10 size-full object-cover" />
          )}
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0f1a14] via-[#0f1a14]/70 to-[#0f1a14]/20" />
          <div className="flex min-h-[300px] flex-col justify-end p-7 sm:p-9">
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
              <AtlasMark className="size-5" /> ATLAS itinerary
            </p>
            <h1 className="mt-3 font-display text-[44px] leading-[1.02] tracking-tight text-white sm:text-[54px]">{trip.name}</h1>
            {runs.length > 0 && (
              <p className="mt-3 text-[15px] font-medium text-white/85">{runs.map((r) => r.place.name).join("  →  ")}</p>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <Chip icon={<CalendarDays className="size-3.5" />}>
                {trip.startDate ? `${fmtDate(trip.startDate, false)} – ${fmtDate(end!)}` : `${trip.days.length} days · dates not set`}
              </Chip>
              <Chip icon={<Users className="size-3.5" />}>
                {trip.travelers} traveller{trip.travelers > 1 ? "s" : ""}
              </Chip>
              <Chip icon={<BedDouble className="size-3.5" />}>
                {runs.length} base{runs.length === 1 ? "" : "s"} · {Math.max(0, trip.days.length - 1)} nights
              </Chip>
              <Chip icon={<MapPin className="size-3.5" />}>{stopCount} stops</Chip>
              {totals.durationMin > 0 && (
                <Chip icon={<Clock className="size-3.5" />}>
                  {formatDuration(totals.durationMin)} travel · {formatDistance(totals.distanceKm, prefs.distanceUnit)}
                </Chip>
              )}
            </div>
          </div>
        </header>

        {trip.aiPlan?.summary && (
          <section className="mt-6 break-inside-avoid rounded-2xl border border-line bg-surface p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">About this trip</p>
            <p className="mt-2 font-display text-[18px] leading-snug text-ink">{trip.aiPlan.summary}</p>
            {trip.aiPlan.routeRationale && <p className="mt-3 text-[13px] leading-relaxed text-muted">{trip.aiPlan.routeRationale}</p>}
          </section>
        )}

        {runs.length > 0 && <RouteOverview trip={trip} runs={runs} places={places} countries={countries} />}

        <div className="mt-6">
          <TripCostSummary budget={budget} isLoading={budgetLoading || isRouting} />
        </div>

        <h2 className="mb-4 mt-10 flex items-baseline gap-3 print:break-before-page">
          <span className="font-display text-[30px] leading-none text-pine">Day by day</span>
          <span className="h-px flex-1 bg-line" />
        </h2>
        <ItineraryDocument trip={trip} places={places} legs={legs} stays={stays} unit={prefs.distanceUnit} printable />

        <footer className="mt-10 flex items-center justify-center gap-2 text-[11px] text-faint">
          <AtlasMark className="size-4" /> Planned with ATLAS · travel times and costs are estimates unless marked live
        </footer>
      </article>
    </div>
  );
}

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[12.5px] font-semibold text-white backdrop-blur-sm">
      {icon}
      {children}
    </span>
  );
}

function RouteOverview({ trip, runs, places, countries }: { trip: Trip; runs: BaseRun[]; places: Map<string, PlaceSummary>; countries: string[] }) {
  const arrival = trip.arrivalSlug ? places.get(trip.arrivalSlug) : undefined;
  const departure = trip.departureSlug ? places.get(trip.departureSlug) : undefined;
  const baseSlugs = new Set(runs.map((r) => r.place.slug));
  const points: SketchPoint[] = [
    ...runs.map((r, i) => ({ slug: r.place.slug, name: r.place.name, coordinates: r.place.coordinates, role: "base" as const, order: i + 1, nights: r.nights })),
    ...[arrival, departure]
      .filter((p): p is PlaceSummary => Boolean(p && !baseSlugs.has(p.slug)))
      .filter((p, i, arr) => arr.findIndex((q) => q.slug === p.slug) === i)
      .map((p) => ({ slug: p.slug, name: p.name, coordinates: p.coordinates, role: "gateway" as const })),
    ...[...new Set(trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug)))]
      .map((s) => places.get(s))
      .filter((p): p is PlaceSummary => Boolean(p && !baseSlugs.has(p.slug)))
      .map((p) => ({ slug: p.slug, name: p.name, coordinates: p.coordinates, role: "sight" as const })),
  ];
  const path = [
    ...(arrival && arrival.slug !== runs[0].place.slug ? [arrival.coordinates] : []),
    ...runs.map((r) => r.place.coordinates),
    ...(departure && departure.slug !== runs.at(-1)!.place.slug ? [departure.coordinates] : []),
  ];

  return (
    <section className="mt-6 break-inside-avoid overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-baseline justify-between px-5 pb-3 pt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-faint">Your route</p>
        <p className="text-[11px] text-faint">Sketch map · not to navigate by</p>
      </div>
      <div className="border-y border-line">
        <RouteSketch points={points} path={path} countryCodes={countries} />
      </div>
      <ol className="flex flex-wrap items-stretch gap-2 p-4">
        {arrival && arrival.slug !== runs[0].place.slug && <RouteStep title={`Arrive · ${arrival.name}`} />}
        {runs.map((r, i) => (
          <RouteStep
            key={`${r.place.slug}-${r.firstDay}`}
            marker={String(i + 1)}
            title={r.place.name}
            detail={`${r.nights} night${r.nights > 1 ? "s" : ""} · ${r.nights > 1 ? `days ${r.firstDay + 1}–${r.firstDay + r.nights}` : `day ${r.firstDay + 1}`}`}
          />
        ))}
        {departure && departure.slug !== runs.at(-1)!.place.slug && <RouteStep title={`Leave · ${departure.name}`} />}
      </ol>
    </section>
  );
}

function RouteStep({ marker, title, detail }: { marker?: string; title: string; detail?: string }) {
  return (
    <li className={cn("flex items-center gap-2.5 rounded-xl px-3 py-2", marker ? "bg-sage-50" : "border border-dashed border-line-strong")}>
      {marker && <span className="grid size-6 shrink-0 place-items-center rounded-full bg-pine text-[11px] font-bold text-paper">{marker}</span>}
      <span className="min-w-0">
        <span className={cn("block text-[13.5px] leading-tight", marker ? "font-bold text-ink" : "font-semibold text-muted")}>{title}</span>
        {detail && <span className="mt-0.5 block text-[11.5px] text-faint">{detail}</span>}
      </span>
    </li>
  );
}
