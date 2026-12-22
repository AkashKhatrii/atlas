"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { Button } from "@/components/ui/button";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { buildSwitzerland2027 } from "@/features/itineraries/example-trip";
import { useCreateTrip, useTripEditor, useTrips } from "@/features/itineraries/hooks";
import { addDay, addStop, containsPlace, createTrip, dayDate } from "@/features/itineraries/operations";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";

const item =
  "flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-ink outline-none data-[highlighted]:bg-sage-50 data-[highlighted]:text-pine";

export function AddToTripMenu({
  slug,
  name,
  className,
  size = "md",
}: {
  slug: string;
  name: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const router = useRouter();
  const { data: trips = [] } = useTrips();
  const { activeTripId, set: setPrefs, defaultMode, travelers } = usePreferences();
  const trip = trips.find((t) => t.id === activeTripId) ?? trips[0];
  const edit = useTripEditor(trip?.id);
  const createTripMutation = useCreateTrip();
  const places = usePlaceIndex();
  const inTrip = trip ? containsPlace(trip, slug) : false;

  const added = (tripId: string, tripName: string, dayLabel: string) =>
    toast({
      title: `Added ${name} to ${dayLabel}`,
      description: tripName,
      action: { label: "View trip", onClick: () => router.push(`/trips/${tripId}`) },
    });

  const createWithPlace = async (example: boolean) => {
    const base = example ? buildSwitzerland2027() : createTrip({ name: "My trip", defaultMode, travelers });
    const withPlace = example && containsPlace(base, slug) ? base : addStop(base, slug, base.days.at(-1)!.id);
    const saved = await createTripMutation.mutateAsync(withPlace);
    added(saved.id, saved.name, `Day ${saved.days.length}`);
  };

  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button variant={inTrip ? "subtle" : "primary"} size={size} className={className}>
          {inTrip ? <Check /> : <Plus />}
          {inTrip ? "In your trip" : "Add to trip"}
          <ChevronDown className="-mr-1 opacity-60" />
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="start" sideOffset={6} className="panel z-[60] max-h-[min(70vh,420px)] w-72 overflow-y-auto p-1.5 scroll-thin">
          {trip ? (
            <>
              <DM.Label className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">
                Add to {trip.name}
              </DM.Label>
              {trip.days.map((day, i) => {
                const first = day.stops[0] ? places.get(day.stops[0].placeSlug)?.name : undefined;
                const date = dayDate(trip, i);
                const here = day.stops.some((s) => s.placeSlug === slug);
                return (
                  <DM.Item
                    key={day.id}
                    className={item}
                    onSelect={() => {
                      edit((t) => addStop(t, slug, day.id));
                      added(trip.id, trip.name, `Day ${i + 1}`);
                    }}
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-sage-50 text-[11px] font-bold text-forest">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      Day {i + 1}
                      <span className="text-muted">{first ? ` · ${first}` : " · empty"}</span>
                    </span>
                    {here ? (
                      <Check className="size-3.5 text-forest" />
                    ) : (
                      date && <span className="text-[11px] text-faint">{formatShort(date)}</span>
                    )}
                  </DM.Item>
                );
              })}
              <DM.Item
                className={item}
                onSelect={() => {
                  edit((t) => {
                    const withDay = addDay(t);
                    return addStop(withDay, slug, withDay.days.at(-1)!.id);
                  });
                  added(trip.id, trip.name, `Day ${trip.days.length + 1}`);
                }}
              >
                <span className="grid size-6 place-items-center rounded-md border border-dashed border-line-strong text-muted">
                  <Plus className="size-3.5" />
                </span>
                New day {trip.days.length + 1}
              </DM.Item>
              {trips.length > 1 && (
                <>
                  <DM.Separator className="my-1 h-px bg-line" />
                  <DM.Label className="px-2.5 pb-1 pt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Switch trip</DM.Label>
                  {trips
                    .filter((t) => t.id !== trip.id)
                    .slice(0, 5)
                    .map((t) => (
                      <DM.Item
                        key={t.id}
                        className={cn(item, "text-muted")}
                        onSelect={(e) => {
                          e.preventDefault();
                          setPrefs({ activeTripId: t.id });
                        }}
                      >
                        {t.name}
                      </DM.Item>
                    ))}
                </>
              )}
            </>
          ) : (
            <>
              <DM.Label className="px-2.5 pb-1 pt-1.5 text-[12px] text-muted">You don’t have a trip yet.</DM.Label>
              <DM.Item className={item} onSelect={() => void createWithPlace(false)}>
                <Plus className="size-4" /> Start a new trip with {name}
              </DM.Item>
              <DM.Item className={item} onSelect={() => void createWithPlace(true)}>
                <Plus className="size-4" /> Use the “Switzerland 2027” example
              </DM.Item>
            </>
          )}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

function formatShort(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
