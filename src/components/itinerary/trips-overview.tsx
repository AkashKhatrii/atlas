"use client";

import { CalendarDays, Ellipsis, Luggage, MapPin, Plus, Sparkles, Trash } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { buildSwitzerland2027 } from "@/features/itineraries/example-trip";
import { useCreateTrip, useDeleteTrip, useTrips } from "@/features/itineraries/hooks";
import { createTrip, dayDate, tripSlugs } from "@/features/itineraries/operations";
import { TRAVEL_MODES, type TravelMode, type Trip } from "@/features/itineraries/types";
import { MODE_LABELS } from "@/components/routing/mode-icon";
import { useAuth } from "@/stores/auth";
import { usePreferences } from "@/stores/preferences";

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function TripsOverview() {
  const { data: trips, isLoading, isError, error, refetch } = useTrips();
  const create = useCreateTrip();
  const router = useRouter();
  const session = useAuth((s) => s.session);
  const [open, setOpen] = useState(false);

  const createExample = () => create.mutate(buildSwitzerland2027(), { onSuccess: (t) => router.push(`/trips/${t.id}`) });

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-5xl px-5 pb-28 pt-8 md:px-10 md:pt-12">
        <header className="flex flex-wrap items-end gap-4">
          <div>
            <p className="eyebrow">Your journeys</p>
            <h1 className="mt-1 font-display text-[42px] leading-none text-pine">My Trips</h1>
            <p className="mt-2 text-[13.5px] text-muted">
              {session ? "Synced to your account." : "Saved in this browser. Sign in from Settings to sync across devices."}
            </p>
          </div>
          <div className="ml-auto flex gap-2">
            <Button onClick={() => setOpen(true)}>
              <Plus /> Empty trip
            </Button>
            <Button variant="primary" asChild>
              <Link href="/start">
                <Sparkles /> Plan a trip
              </Link>
            </Button>
          </div>
        </header>

        {isLoading && (
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-sage-50" />
            ))}
          </div>
        )}
        {isError && (
          <div role="alert" className="mt-10 rounded-2xl border border-danger/30 bg-danger/5 p-5 text-[13px]">
            <p className="font-bold text-danger">Couldn’t load your trips.</p>
            <p className="mt-1 text-muted">{(error as Error).message}</p>
            <Button size="sm" className="mt-3" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        )}
        {trips && trips.length === 0 && (
          <div className="mt-10 rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center">
            <Luggage className="mx-auto size-8 text-sage" />
            <p className="mt-3 font-display text-3xl text-pine">No trips yet</p>
            <p className="mx-auto mt-2 max-w-sm text-[13.5px] text-muted">
              Answer four quick questions for a ready-made draft, or open a six-day Swiss example to see how planning works.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button onClick={createExample} disabled={create.isPending}>
                Load the example
              </Button>
              <Button onClick={() => setOpen(true)}>
                <Plus /> Empty trip
              </Button>
              <Button variant="primary" asChild>
                <Link href="/start">
                  <Sparkles /> Plan a trip
                </Link>
              </Button>
            </div>
          </div>
        )}
        {trips && trips.length > 0 && (
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...trips]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .map((t) => (
                <li key={t.id}>
                  <TripCard trip={t} />
                </li>
              ))}
          </ul>
        )}
      </div>
      <NewTripDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function TripCard({ trip }: { trip: Trip }) {
  const slugs = [...new Set(tripSlugs(trip))];
  const places = usePlaceIndex(slugs);
  const del = useDeleteTrip();
  const [confirm, setConfirm] = useState(false);
  const cover = slugs.map((s) => places.get(s)?.thumbUrl).find(Boolean);
  const names = slugs
    .map((s) => places.get(s))
    .filter((p) => p?.kind === "destination")
    .map((p) => p!.name);
  const end = trip.startDate ? dayDate(trip, trip.days.length - 1) : null;

  return (
    <article className="group relative overflow-hidden rounded-2xl border border-line bg-white/70 transition-shadow hover:shadow-[0_12px_30px_-14px_rgb(38_60_48/0.35)]">
      <Link href={`/trips/${trip.id}`} className="block">
        <div className="relative h-36 bg-sage-50">
          {cover ? (
            <Image
              src={cover}
              alt=""
              fill
              unoptimized
              sizes="400px"
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="grid h-full place-items-center">
              <MapPin className="size-6 text-sage" />
            </div>
          )}
        </div>
        <div className="p-4">
          <h2 className="font-display text-[24px] leading-tight text-pine">{trip.name}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
            <CalendarDays className="size-3.5" />
            {trip.startDate ? `${fmtDate(trip.startDate)} – ${fmtDate(end!)}` : "Dates not set"} · {trip.days.length} day
            {trip.days.length > 1 ? "s" : ""}
          </p>
          <p className="mt-2 line-clamp-2 text-[12.5px] text-ink/75">{names.length ? names.join(" · ") : "No stops yet"}</p>
        </div>
      </Link>
      <DM.Root>
        <DM.Trigger
          aria-label={`Options for ${trip.name}`}
          className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-white/90 text-pine shadow-sm hover:bg-white"
        >
          <Ellipsis className="size-4" />
        </DM.Trigger>
        <DM.Portal>
          <DM.Content align="end" sideOffset={4} className="panel z-[60] w-40 p-1">
            <DM.Item
              onSelect={() => setConfirm(true)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-danger outline-none data-[highlighted]:bg-danger/10"
            >
              <Trash className="size-3.5" /> Delete trip
            </DM.Item>
          </DM.Content>
        </DM.Portal>
      </DM.Root>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent title={`Delete “${trip.name}”?`} description="This permanently removes the trip, its days, notes and expenses.">
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate(trip.id, { onSuccess: () => setConfirm(false) })}>
              Delete trip
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}

export function NewTripDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const create = useCreateTrip();
  const router = useRouter();
  const prefs = usePreferences();
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New trip" description="You can change everything later.">
        <form
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const name = String(f.get("name") ?? "").trim();
            const days = Number(f.get("days"));
            const travelers = Number(f.get("travelers"));
            if (!name) return setError("Give your trip a name.");
            if (!Number.isInteger(days) || days < 1 || days > 60) return setError("Days must be between 1 and 60.");
            if (!Number.isInteger(travelers) || travelers < 1 || travelers > 20) return setError("Travellers must be between 1 and 20.");
            setError(null);
            create.mutate(
              createTrip({
                name,
                startDate: String(f.get("start") || "") || null,
                dayCount: days,
                travelers,
                defaultMode: f.get("mode") as TravelMode,
              }),
              {
                onSuccess: (t) => {
                  onOpenChange(false);
                  router.push(`/trips/${t.id}`);
                },
              },
            );
          }}
        >
          <div className="col-span-2">
            <Label htmlFor="trip-name">Name</Label>
            <Input id="trip-name" name="name" autoFocus placeholder="Switzerland 2027" maxLength={80} />
          </div>
          <div>
            <Label htmlFor="trip-start">Start date</Label>
            <Input id="trip-start" name="start" type="date" />
          </div>
          <div>
            <Label htmlFor="trip-days">Days</Label>
            <Input id="trip-days" name="days" type="number" min={1} max={60} defaultValue={5} />
          </div>
          <div>
            <Label htmlFor="trip-travelers">Travellers</Label>
            <Input id="trip-travelers" name="travelers" type="number" min={1} max={20} defaultValue={prefs.travelers} />
          </div>
          <div>
            <Label htmlFor="trip-mode">Getting around</Label>
            <Select id="trip-mode" name="mode" defaultValue={prefs.defaultMode}>
              {TRAVEL_MODES.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </Select>
          </div>
          {error && (
            <p role="alert" className="col-span-2 text-[12.5px] text-danger">
              {error}
            </p>
          )}
          <div className="col-span-2 mt-1 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              Create trip
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
