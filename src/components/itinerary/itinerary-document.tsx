"use client";

import { BedDouble, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { CategoryIcon } from "@/components/map/category-icon";
import { MODE_LABELS, ModeIcon } from "@/components/routing/mode-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceSummary } from "@/features/destinations/summary";
import { shownDayText } from "@/features/itineraries/day-copy";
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
        const morning = legFor((l) => (l.kind === "from-stay" || l.kind === "from-arrival") && l.dayIndex === dayIndex);
        const evening = legFor((l) => l.kind === "to-stay" && l.dayIndex === dayIndex);
        const departure = legFor((l) => l.kind === "to-departure" && l.dayIndex === dayIndex);
        const firstBaseSlug = stay?.slug ?? day.stops[0]?.placeSlug;
        const arrivalNote =
          dayIndex === 0 && trip.arrivalSlug && firstBaseSlug && trip.arrivalSlug !== firstBaseSlug
            ? `Arrive in ${places.get(trip.arrivalSlug)?.name ?? trip.arrivalSlug} · travel to ${places.get(firstBaseSlug)?.name ?? firstBaseSlug} (time depends on arrival)`
            : null;
        const where =
          stayPlace?.name ??
          places.get(day.stops[0]?.placeSlug ?? "")?.name ??
          (departure ? `Departure · ${places.get(departure.leg.toSlug)?.name ?? "home"}` : undefined);
        return (
          <section
            key={day.id}
            className={cn(
              "break-inside-avoid",
              printable ? "overflow-hidden rounded-2xl border border-line bg-surface" : "",
            )}
          >
            <header className={cn("flex items-start gap-4", printable && "border-b border-line bg-sage-50/60 px-5 py-4")}>
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-pine text-paper">
                <span className="text-center leading-none">
                  <span className="block text-[9.5px] font-bold uppercase tracking-[0.14em] opacity-70">Day</span>
                  <span className="mt-0.5 block font-display text-[24px]">{dayIndex + 1}</span>
                </span>
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="block font-display text-[21px] leading-tight text-ink">{where ?? `Day ${dayIndex + 1}`}</span>
                <span className="mt-0.5 block text-[12.5px] font-semibold text-muted">
                  {date ? fmtDay(date) : `Day ${dayIndex + 1}`}
                  {day.stops.length > 0 && ` · ${day.stops.length} stop${day.stops.length > 1 ? "s" : ""}`}
                </span>
                {shownDayText(day.summary, day, places.values(), (slug) => places.get(slug)?.name) && (
                  <span className="mt-1.5 block text-[13.5px] leading-relaxed text-ink/85">
                    {shownDayText(day.summary, day, places.values(), (slug) => places.get(slug)?.name)}
                  </span>
                )}
                {day.note && <span className="mt-1.5 block text-[13px] italic leading-relaxed text-ink/75">{day.note}</span>}
              </span>
            </header>

            <div className={cn(printable && "px-5 py-4")}>
              {day.stops.length === 0 && !departure && !morning && <p className="text-[13px] text-muted">A free day — no stops planned.</p>}
              {arrivalNote && !morning && <p className="mb-2 rounded-lg bg-sand-50 px-3 py-2 text-[12.5px] text-ink/80">{arrivalNote}</p>}
              <ol className="relative grid gap-0.5">
                <span className="absolute bottom-6 left-[27px] top-6 w-px border-l border-dashed border-line-strong" aria-hidden />
                {morning && <LegLine state={morning} unit={unit} label={morning.leg.kind === "from-arrival" ? `From ${places.get(morning.leg.fromSlug)?.name ?? "your arrival"} (arrival)` : `From ${places.get(morning.leg.fromSlug)?.name ?? "your stay"}`} />}
                {day.stops.map((stop, i) => {
                  const place = places.get(stop.placeSlug);
                  const arriving = i > 0 ? legFor((l) => l.kind === "stop" && l.toStopId === stop.id) : undefined;
                  return (
                    <li key={stop.id}>
                      {arriving && <LegLine state={arriving} unit={unit} />}
                      <div className="relative flex items-start gap-3.5 py-1.5">
                        <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-sage-50 ring-2 ring-surface">
                          {place?.thumbUrl ? (
                            <Image src={place.thumbUrl} alt="" fill unoptimized sizes="56px" className="object-cover" />
                          ) : (
                            place && (
                              <CategoryIcon
                                category={place.category}
                                className="absolute inset-0 m-auto size-5"
                                style={{ color: CATEGORY_STYLES[place.category].color }}
                              />
                            )
                          )}
                        </span>
                        <span className="min-w-0 pt-0.5">
                          <span className="block text-[15px] font-bold leading-snug text-ink">{place?.name ?? stop.placeSlug}</span>
                          {place && (
                            <span className="mt-0.5 flex items-center gap-1 text-[12px] text-muted">
                              <CategoryIcon category={place.category} className="size-3" style={{ color: CATEGORY_STYLES[place.category].color }} />
                              {place.settlementType
                                ? place.settlementType[0].toUpperCase() + place.settlementType.slice(1)
                                : CATEGORY_STYLES[place.category].label}
                              {" · "}
                              {place.region}
                            </span>
                          )}
                          {printable && (stop.aiNote || place?.summary) && (
                            <span className="mt-1 line-clamp-2 block text-[12.5px] leading-relaxed text-ink/70">{stop.aiNote ?? place?.summary}</span>
                          )}
                          {stop.note && <span className="mt-1 block text-[12.5px] italic text-ink/70">{stop.note}</span>}
                        </span>
                      </div>
                    </li>
                  );
                })}
                {evening && <LegLine state={evening} unit={unit} label={`To ${places.get(evening.leg.toSlug)?.name ?? "your stay"}`} />}
                {departure && <LegLine state={departure} unit={unit} label={`To ${places.get(departure.leg.toSlug)?.name ?? "your departure"} (departure)`} />}
              </ol>
            </div>

            {printable && (day.aiNote || day.diningNote) && (
              <div className="mx-5 mb-4 space-y-1 rounded-xl bg-sand-50 px-4 py-3 text-[12.5px] leading-relaxed text-ink/80">
                {shownDayText(day.aiNote, day, places.values(), (slug) => places.get(slug)?.name) && (
                  <p>{shownDayText(day.aiNote, day, places.values(), (slug) => places.get(slug)?.name)}</p>
                )}
                {day.diningNote && (
                  <p>
                    <span className="font-semibold text-ink">Eat: </span>
                    {day.diningNote}
                  </p>
                )}
              </div>
            )}

            {stay && (
              <footer className={cn("flex items-center gap-2 text-[13px] text-ink/80", printable ? "border-t border-line bg-paper-deep/50 px-5 py-3" : "mt-2")}>
                <BedDouble className="size-4 text-forest" />
                Night in <span className="font-semibold">{stayPlace?.name ?? stay.slug}</span>
                {!stay.chosen && <span className="text-faint">(suggested)</span>}
              </footer>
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
    <div className="relative flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1 pl-[19px] text-[12px] text-muted">
      <span className="z-10 grid size-[18px] shrink-0 place-items-center rounded-full bg-surface ring-1 ring-line-strong">
        <ModeIcon mode={route?.mode ?? leg.mode} className="size-3 text-forest" />
      </span>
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
