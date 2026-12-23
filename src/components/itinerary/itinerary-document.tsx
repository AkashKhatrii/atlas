"use client";

import { BedDouble, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { CategoryIcon } from "@/components/map/category-icon";
import { MODE_LABELS, ModeIcon } from "@/components/routing/mode-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceSummary } from "@/features/destinations/summary";
import { dayDate } from "@/features/itineraries/operations";
import type { NightStay, Trip, TripLeg } from "@/features/itineraries/types";
import type { LegState } from "@/features/routing/hooks";
import { TRANSPORT_MODE_LABEL } from "@/features/transport/types";
import { onBoard } from "./leg-connector";
import { formatDistance, formatDuration, type DistanceUnit } from "@/lib/units";
import { cn } from "@/lib/utils";

const fmtDay = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function routeLabel(route: NonNullable<LegState["route"]>): string {
  if (route.verification !== "live") return route.basis === "estimated" ? "Estimate" : "Rough estimate";
  return route.scheduleBasis === "reference-date" ? "Timetable*" : "Live";
}

/**
 * Read-only, day-by-day itinerary: stops, travel between them (with how each
 * time was obtained) and where each night is spent. Used for shared links and printing.
 */
export function ItineraryDocument({
  trip,
  places,
  legs,
  stays,
  unit,
  printable,
}: {
  trip: Trip;
  places: Map<string, PlaceSummary>;
  legs: LegState[];
  stays: (NightStay | null)[];
  unit: DistanceUnit;
  printable?: boolean;
}) {
  const legFor = (match: (l: TripLeg) => boolean) => legs.find((l) => match(l.leg));
  const hasReferenceTimes = legs.some((l) => l.route?.verification === "live" && l.route.scheduleBasis === "reference-date");
  const hasDemo = legs.some((l) => l.route?.verification === "demo");

  return (
    <div className="grid gap-6">
      {trip.days.map((day, dayIndex) => {
        const date = dayDate(trip, dayIndex);
        const stay = stays[dayIndex];
        const stayPlace = stay ? places.get(stay.slug) : undefined;
        const morning = legFor((l) => l.kind === "from-stay" && l.dayIndex === dayIndex);
        const evening = legFor((l) => l.kind === "to-stay" && l.dayIndex === dayIndex);
        return (
          <section key={day.id} className={cn("break-inside-avoid", printable && "border-b border-line pb-5 last:border-0")}>
            <h2 className="flex items-baseline gap-2">
              <span className="font-display text-[24px] leading-none text-pine">Day {dayIndex + 1}</span>
              {date && <span className="text-[13px] font-semibold text-muted">{fmtDay(date)}</span>}
            </h2>
            {day.note && <p className="mt-1.5 text-[13px] italic text-muted">{day.note}</p>}

            {day.stops.length === 0 && <p className="mt-2 text-[13px] text-muted">No stops planned.</p>}
            <ol className="mt-3 grid gap-1">
              {morning && <LegLine state={morning} unit={unit} label={`From ${places.get(morning.leg.fromSlug)?.name ?? "your stay"}`} />}
              {day.stops.map((stop, i) => {
                const place = places.get(stop.placeSlug);
                const arriving = i > 0 ? legFor((l) => l.kind === "stop" && l.toStopId === stop.id) : undefined;
                return (
                  <li key={stop.id}>
                    {arriving && <LegLine state={arriving} unit={unit} />}
                    <div className="flex items-center gap-3 py-1">
                      {!printable && (
                        <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-sage-50">
                          {place?.thumbUrl && <Image src={place.thumbUrl} alt="" fill unoptimized sizes="44px" className="object-cover" />}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block text-[14.5px] font-semibold text-ink">{place?.name ?? stop.placeSlug}</span>
                        {place && (
                          <span className="flex items-center gap-1 text-[12px] text-muted">
                            <CategoryIcon category={place.category} className="size-3" style={{ color: CATEGORY_STYLES[place.category].color }} />
                            {place.settlementType
                              ? place.settlementType[0].toUpperCase() + place.settlementType.slice(1)
                              : CATEGORY_STYLES[place.category].label}
                            {" · "}
                            {place.region}
                          </span>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
              {evening && <LegLine state={evening} unit={unit} label={`To ${places.get(evening.leg.toSlug)?.name ?? "your stay"}`} />}
            </ol>

            {stay && (
              <p className="mt-2 flex items-center gap-2 text-[13px] text-ink/80">
                <BedDouble className="size-4 text-forest" />
                Night in <span className="font-semibold">{stayPlace?.name ?? stay.slug}</span>
                {!stay.chosen && <span className="text-faint">(suggested)</span>}
              </p>
            )}
          </section>
        );
      })}

      {(hasReferenceTimes || hasDemo) && (
        <footer className="grid gap-1 text-[11.5px] leading-relaxed text-faint">
          {hasReferenceTimes && <p>* Timetable: the trip date is beyond the published timetable, so times are from a reference date.</p>}
          {hasDemo && (
            <p>
              Estimate: door-to-door time from typical speeds, station access and changes (rough estimate: straight-line distance with a detour factor). Not a
              timetable or directions.
            </p>
          )}
        </footer>
      )}
    </div>
  );
}

function LegLine({ state, unit, label }: { state: LegState; unit: DistanceUnit; label?: string }) {
  const { route, isLoading, error, leg } = state;
  return (
    <div className="flex items-center gap-2 py-0.5 pl-3 text-[12px] text-muted">
      <ModeIcon mode={route?.mode ?? leg.mode} className="size-3.5 text-forest" />
      {label && <span className="font-semibold text-ink/70">{label}</span>}
      {isLoading && (
        <span className="flex items-center gap-1">
          <LoaderCircle className="size-3 animate-spin" /> Routing…
        </span>
      )}
      {error && !isLoading && !route && <span>{MODE_LABELS[leg.mode]} · route unavailable</span>}
      {route && (
        <span className="tabular-nums">
          {route.journey ? TRANSPORT_MODE_LABEL[route.journey.mode] : MODE_LABELS[route.mode]} · {formatDuration(route.durationMin)} door to door
          {onBoard(route) !== null && ` (${formatDuration(onBoard(route)!)} on board)`} · {formatDistance(route.distanceKm, unit)} ·{" "}
          <span className={route.verification === "live" ? "text-forest" : "text-demo"}>{routeLabel(route)}</span>
        </span>
      )}
    </div>
  );
}
