"use client";

import { ArrowUpRight, CalendarDays, Ellipsis, Globe2, Luggage, MapPin, Plus, Sparkles, Timer, Trash } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, type Transition } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { buildSwitzerland2027 } from "@/features/itineraries/example-trip";
import { useCreateTrip, useDeleteTrip, useTrips } from "@/features/itineraries/hooks";
import { createTrip, dayDate, tripSlugs } from "@/features/itineraries/operations";
import { TRAVEL_MODES, type TravelMode, type Trip } from "@/features/itineraries/types";
import { VALIDATION_STATUS_LABEL } from "@/features/planning/assessment";
import { MODE_LABELS } from "@/components/routing/mode-icon";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { usePreferences } from "@/stores/preferences";

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** One spring for the whole page, so entrances, hovers and reflows feel like the same material. */
const SPRING: Transition = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 };
const LAYOUT: Transition = { type: "spring", stiffness: 380, damping: 36 };

const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: SPRING },
};
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } } };

const DAY_MS = 86_400_000;
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

function editedAgo(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / DAY_MS);
  if (Math.abs(days) < 1) {
    const hours = Math.round((new Date(iso).getTime() - Date.now()) / 3_600_000);
    return Math.abs(hours) < 1 ? "just now" : relative.format(hours, "hour");
  }
  return Math.abs(days) < 30 ? relative.format(days, "day") : relative.format(Math.round(days / 30), "month");
}

/** Days from today (local) until an ISO date; negative when it has passed. */
function daysUntil(iso: string): number {
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((new Date(`${iso}T00:00:00Z`).getTime() - start) / DAY_MS);
}

export function TripsOverview() {
  const { data: trips, isLoading, isError, error, refetch } = useTrips();
  const create = useCreateTrip();
  const router = useRouter();
  const session = useAuth((s) => s.session);
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => [...(trips ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [trips]);

  const createExample = () => create.mutate(buildSwitzerland2027(), { onSuccess: (t) => router.push(`/trips/${t.id}`) });

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full overflow-y-auto scroll-thin">
        <div className="mx-auto max-w-5xl px-5 pb-28 pt-8 md:px-10 md:pt-12">
          <motion.header variants={stagger} initial="hidden" animate="show" className="flex flex-wrap items-end gap-4">
            <div>
              <motion.p variants={rise} className="eyebrow">
                Your journeys
              </motion.p>
              <motion.h1 variants={rise} className="mt-1 font-display text-[42px] leading-none text-pine">
                My Trips
              </motion.h1>
              <motion.p variants={rise} className="mt-2 text-[13.5px] text-muted">
                {session ? "Synced to your account." : "Saved in this browser. Sign in from Settings to sync across devices."}
              </motion.p>
            </div>
            <motion.div variants={rise} className="ml-auto flex gap-2">
              <Button onClick={() => setOpen(true)} className="transition-transform active:scale-[0.97]">
                <Plus /> Empty trip
              </Button>
              <Button variant="primary" asChild className="transition-transform active:scale-[0.97]">
                <Link href="/start">
                  <Sparkles /> Plan a trip
                </Link>
              </Button>
            </motion.div>
          </motion.header>

          {sorted.length > 0 && <TripsSummary trips={sorted} />}

          {isLoading && (
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading trips">
              {[0, 1, 2].map((i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          )}

          {isError && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={SPRING}
              className="mt-10 rounded-2xl border border-danger/30 bg-danger/5 p-5 text-[13px]"
            >
              <p className="font-bold text-danger">Couldn’t load your trips.</p>
              <p className="mt-1 text-muted">{(error as Error).message}</p>
              <Button size="sm" className="mt-3" onClick={() => refetch()}>
                Try again
              </Button>
            </motion.div>
          )}

          {trips && trips.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={SPRING}
              className="mt-10 rounded-3xl border border-dashed border-line-strong px-6 py-14 text-center"
            >
              <Luggage className="atlas-float mx-auto size-8 text-sage" />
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
            </motion.div>
          )}

          {sorted.length > 0 && (
            <motion.ul layout className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <AnimatePresence mode="popLayout" initial>
                {sorted.map((t, i) => (
                  <motion.li
                    key={t.id}
                    layout
                    initial={{ opacity: 0, y: 22, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
                    transition={{ default: { ...SPRING, delay: Math.min(i, 9) * 0.055 }, layout: LAYOUT }}
                  >
                    <TripCard trip={t} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
        </div>
        <NewTripDialog open={open} onOpenChange={setOpen} />
      </div>
    </MotionConfig>
  );
}

/** A quiet line of facts across all trips: how many, how long, where, and what's next. */
function TripsSummary({ trips }: { trips: Trip[] }) {
  const slugs = useMemo(() => [...new Set(trips.flatMap(tripSlugs))], [trips]);
  const places = usePlaceIndex(slugs);
  const countries = new Set(slugs.map((s) => places.get(s)?.countryCode).filter(Boolean)).size;
  const days = trips.reduce((sum, t) => sum + t.days.length, 0);
  const next = trips
    .filter((t) => t.startDate && daysUntil(t.startDate) >= 0)
    .sort((a, b) => a.startDate!.localeCompare(b.startDate!))[0];
  const until = next?.startDate ? daysUntil(next.startDate) : null;

  const items = [
    { icon: Luggage, label: `${trips.length} trip${trips.length === 1 ? "" : "s"}` },
    { icon: CalendarDays, label: `${days} day${days === 1 ? "" : "s"} planned` },
    ...(countries ? [{ icon: Globe2, label: `${countries} countr${countries === 1 ? "y" : "ies"}` }] : []),
    ...(next && until !== null
      ? [{ icon: Timer, label: `${next.name} ${until === 0 ? "starts today" : until === 1 ? "starts tomorrow" : `in ${until} days`}`, href: `/trips/${next.id}` }]
      : []),
  ];

  return (
    <motion.ul variants={stagger} initial="hidden" animate="show" className="mt-6 flex flex-wrap gap-2" aria-label="Trip summary">
      {items.map(({ icon: Icon, label, href }: { icon: typeof Luggage; label: string; href?: string }) => {
        const body = (
          <>
            <Icon className="size-3.5 text-sage" />
            {label}
          </>
        );
        const chip = "inline-flex items-center gap-1.5 rounded-full border border-line bg-white/60 px-3 py-1.5 text-[12.5px] text-ink/80 backdrop-blur-sm";
        return (
          <motion.li key={label} variants={rise}>
            {href ? (
              <Link href={href} className={cn(chip, "transition-colors hover:border-sage hover:text-pine")}>
                {body}
                <ArrowUpRight className="size-3 opacity-60" />
              </Link>
            ) : (
              <span className={chip}>{body}</span>
            )}
          </motion.li>
        );
      })}
    </motion.ul>
  );
}

function SkeletonCard() {
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white/60">
      <div className="atlas-shimmer h-40 bg-sage-50" />
      <div className="space-y-2.5 p-4">
        <div className="atlas-shimmer h-5 w-3/4 rounded-md bg-sage-50" />
        <div className="atlas-shimmer h-3 w-1/2 rounded-md bg-sage-50" />
        <div className="atlas-shimmer h-3 w-2/3 rounded-md bg-sage-50" />
      </div>
    </div>
  );
}

const STATUS_DOT: Record<NonNullable<Trip["validation"]>["status"], string> = {
  ready: "bg-forest",
  "ready-with-warnings": "bg-sand",
  "needs-attention": "bg-danger",
  incomplete: "bg-faint",
};

function TripCard({ trip }: { trip: Trip }) {
  const slugs = [...new Set(tripSlugs(trip))];
  const places = usePlaceIndex(slugs);
  const del = useDeleteTrip();
  const [confirm, setConfirm] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const cover = slugs.map((s) => places.get(s)?.thumbUrl).find(Boolean);
  const names = slugs
    .map((s) => places.get(s))
    .filter((p) => p?.kind === "destination")
    .map((p) => p!.name);
  const end = trip.startDate ? dayDate(trip, trip.days.length - 1) : null;
  const status = trip.validation?.status;

  return (
    <motion.article
      whileHover={{ y: -4 }}
      whileTap={{ scale: 0.985 }}
      transition={SPRING}
      className="group relative h-full overflow-hidden rounded-2xl border border-line bg-white/70 shadow-[0_1px_0_rgb(38_60_48/0.04)] transition-[box-shadow,border-color] duration-300 hover:border-line-strong hover:shadow-[0_22px_44px_-22px_rgb(38_60_48/0.45)] focus-within:border-line-strong"
    >
      <Link href={`/trips/${trip.id}`} className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-sage focus-visible:ring-offset-2">
        <div className="relative h-40 overflow-hidden bg-sage-50">
          {cover ? (
            <Image
              src={cover}
              alt=""
              fill
              unoptimized
              sizes="400px"
              onLoad={() => setLoaded(true)}
              className={cn(
                "object-cover transition-[transform,opacity,filter] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]",
                loaded ? "opacity-100 blur-0" : "opacity-0 blur-sm",
              )}
            />
          ) : (
            <div className="grid h-full place-items-center bg-[radial-gradient(120%_90%_at_30%_20%,var(--sage-50),transparent)]">
              <MapPin className="size-6 text-sage transition-transform duration-500 group-hover:-translate-y-1" />
            </div>
          )}
          {!loaded && cover && <div className="atlas-shimmer absolute inset-0" aria-hidden />}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-black/0 to-black/0 opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
          <span className="absolute left-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-[11.5px] font-semibold text-white backdrop-blur-md">
            {trip.days.length} day{trip.days.length === 1 ? "" : "s"}
          </span>
          <span aria-hidden className="pointer-events-none absolute bottom-3 left-3 inline-flex translate-y-2 items-center gap-1 text-[12.5px] font-semibold text-white opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-y-0 group-hover:opacity-100">
            Open trip <ArrowUpRight className="size-3.5" />
          </span>
        </div>
        <div className="p-4">
          <h2 className="font-display text-[24px] leading-tight text-pine">{trip.name}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
            <CalendarDays className="size-3.5" />
            {trip.startDate ? `${fmtDate(trip.startDate)} – ${fmtDate(end!)}` : "Dates not set"}
          </p>
          <p className="mt-2 line-clamp-2 min-h-[2.5em] text-[12.5px] text-ink/75">{names.length ? names.join(" · ") : "No stops yet"}</p>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-[11.5px] text-faint">
            {status ? (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <span className={cn("size-1.5 rounded-full", STATUS_DOT[status])} />
                {VALIDATION_STATUS_LABEL[status]}
              </span>
            ) : (
              <span>Draft</span>
            )}
            <span>Edited {editedAgo(trip.updatedAt)}</span>
          </div>
        </div>
      </Link>
      <DM.Root>
        <DM.Trigger
          aria-label={`Options for ${trip.name}`}
          className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-white/90 text-pine shadow-sm backdrop-blur-md transition-[opacity,transform,background-color] duration-200 hover:scale-105 hover:bg-white focus-visible:opacity-100 data-[state=open]:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <Ellipsis className="size-4" />
        </DM.Trigger>
        <DM.Portal>
          <DM.Content align="end" sideOffset={6} className="atlas-enter atlas-menu-origin panel z-[60] w-44 p-1">
            <DM.Item
              onSelect={() => setConfirm(true)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-danger outline-none transition-colors data-[highlighted]:bg-danger/10"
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
              {del.isPending ? "Deleting…" : "Delete trip"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </motion.article>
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
          <AnimatePresence>
            {error && (
              <motion.p
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="col-span-2 text-[12.5px] text-danger"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>
          <div className="col-span-2 mt-1 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create trip"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
