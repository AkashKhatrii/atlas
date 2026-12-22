"use client";

import { ArrowLeft, LoaderCircle, Printer } from "lucide-react";
import Link from "next/link";
import { ItineraryDocument } from "@/components/itinerary/itinerary-document";
import { AtlasMark } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { useTrip } from "@/features/itineraries/hooks";
import { dayDate, tripSlugs } from "@/features/itineraries/operations";
import { useTripRoutes } from "@/features/routing/hooks";
import { usePreferences } from "@/stores/preferences";

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A clean, printable day-by-day itinerary; the browser's print dialog saves it as PDF. */
export function PrintTrip({ tripId }: { tripId: string }) {
  const { data: trip, isLoading } = useTrip(tripId);
  const places = usePlaceIndex(trip ? tripSlugs(trip) : []);
  const { legs, stays, isRouting } = useTripRoutes(trip, places);
  const prefs = usePreferences();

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

  return (
    <div className="min-h-dvh bg-paper print:bg-white">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-paper/95 px-5 py-3 backdrop-blur print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft /> Back to planner
          </Link>
        </Button>
        <span className="ml-auto text-[12px] text-muted">{isRouting ? "Finishing travel times…" : "Choose “Save as PDF” in the print dialog for a file."}</span>
        <Button variant="primary" size="sm" onClick={() => window.print()} disabled={isRouting}>
          <Printer /> Print
        </Button>
      </div>

      <article className="mx-auto max-w-2xl px-6 py-8 print:max-w-none print:px-0 print:py-0">
        <header className="mb-6 border-b border-line pb-5">
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-faint">
            <AtlasMark className="size-5" /> ATLAS itinerary
          </p>
          <h1 className="mt-2 font-display text-[36px] leading-tight text-pine">{trip.name}</h1>
          <p className="mt-1 text-[13px] text-muted">
            {trip.startDate ? `${fmtDate(trip.startDate)} – ${fmtDate(end!)}` : "Dates not set"} · {trip.days.length} day
            {trip.days.length > 1 ? "s" : ""} · {trip.travelers} traveller{trip.travelers > 1 ? "s" : ""}
          </p>
        </header>
        <ItineraryDocument trip={trip} places={places} legs={legs} stays={stays} unit={prefs.distanceUnit} printable />
      </article>
    </div>
  );
}
