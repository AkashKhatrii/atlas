"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { Button } from "@/components/ui/button";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { useCreateTrip, useTripEditor, useTrips } from "@/features/itineraries/hooks";
import { addDay, addStop, containsPlace, createTrip } from "@/features/itineraries/operations";
import type { Trip } from "@/features/itineraries/types";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";

const item =
  "flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-ink outline-none data-[highlighted]:bg-sage-50 data-[highlighted]:text-pine";

/** Adds the places (in the given order) to one day, skipping any already in the trip. */
export function addPlacesToDay(trip: Trip, slugs: string[], dayId: string): Trip {
  return slugs.reduce((t, slug) => (containsPlace(t, slug) ? t : addStop(t, slug, dayId)), trip);
}

/** "Add N places to trip": pick a day of the active trip, a new day, or start a trip with them. */
export function AddPlacesMenu({
  slugs,
  newTripName,
  onAdded,
  className,
}: {
  slugs: string[];
  newTripName: string;
  onAdded: () => void;
  className?: string;
}) {
  const router = useRouter();
  const { data: trips = [] } = useTrips();
  const { activeTripId, defaultMode, travelers } = usePreferences();
  const trip = trips.find((t) => t.id === activeTripId) ?? trips[0];
  const edit = useTripEditor(trip?.id);
  const createTripMutation = useCreateTrip();
  const places = usePlaceIndex();
  const count = slugs.length;
  const fresh = trip ? slugs.filter((s) => !containsPlace(trip, s)) : slugs;
  const plural = (n: number) => `${n} place${n === 1 ? "" : "s"}`;

  const done = (tripId: string, tripName: string, where: string, added: number) => {
    const skipped = count - added;
    toast({
      title: `Added ${plural(added)} to ${where}`,
      description: skipped ? `${tripName} · ${skipped} already in the trip` : tripName,
      action: { label: "View trip", onClick: () => router.push(`/trips/${tripId}`) },
    });
    onAdded();
  };

  // Failures are reported by useCreateTrip's error toast.
  const startTrip = () => {
    const base = createTrip({ name: newTripName, defaultMode, travelers });
    createTripMutation.mutate(addPlacesToDay(base, slugs, base.days[0].id), {
      onSuccess: (saved) => done(saved.id, saved.name, "Day 1", count),
    });
  };

  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button variant="primary" disabled={!count} className={cn("justify-center", className)}>
          <Plus />
          {count ? `Add ${plural(count)} to trip` : "Select places to add"}
          <ChevronDown className="-mr-1 opacity-60" />
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          side="top"
          align="end"
          sideOffset={6}
          className="panel z-[60] max-h-[min(70vh,420px)] w-72 overflow-y-auto p-1.5 scroll-thin"
        >
          {trip ? (
            <>
              <DM.Label className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">
                Add to {trip.name}
              </DM.Label>
              {fresh.length < count && (
                <p className="px-2.5 pb-1 text-[11.5px] text-muted">
                  {count - fresh.length} of these {count === 1 ? "is" : "are"} already in the trip and won’t be added twice.
                </p>
              )}
              <DM.Item
                className={item}
                disabled={!fresh.length}
                onSelect={() => {
                  edit((t) => {
                    const withDay = addDay(t);
                    return addPlacesToDay(withDay, slugs, withDay.days.at(-1)!.id);
                  });
                  done(trip.id, trip.name, `new Day ${trip.days.length + 1}`, fresh.length);
                }}
              >
                <span className="grid size-6 place-items-center rounded-md border border-dashed border-line-strong text-muted">
                  <Plus className="size-3.5" />
                </span>
                New day {trip.days.length + 1}
              </DM.Item>
              {trip.days.map((day, i) => {
                const first = day.stops[0] ? places.get(day.stops[0].placeSlug)?.name : undefined;
                return (
                  <DM.Item
                    key={day.id}
                    className={item}
                    disabled={!fresh.length}
                    onSelect={() => {
                      edit((t) => addPlacesToDay(t, slugs, day.id));
                      done(trip.id, trip.name, `Day ${i + 1}`, fresh.length);
                    }}
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-sage-50 text-[11px] font-bold text-forest">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      Day {i + 1}
                      <span className="text-muted">{first ? ` · ${first}` : " · empty"}</span>
                    </span>
                  </DM.Item>
                );
              })}
              <DM.Separator className="my-1 h-px bg-line" />
              <DM.Item className={item} onSelect={startTrip}>
                <Plus className="size-4" /> Start a new trip “{newTripName}”
              </DM.Item>
            </>
          ) : (
            <>
              <DM.Label className="px-2.5 pb-1 pt-1.5 text-[12px] text-muted">You don’t have a trip yet.</DM.Label>
              <DM.Item className={item} onSelect={startTrip}>
                <Plus className="size-4" /> Start “{newTripName}” with {plural(count)}
              </DM.Item>
            </>
          )}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
