"use client";

import { CalendarDays, Copy, LoaderCircle, Printer, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ItineraryDocument } from "@/components/itinerary/itinerary-document";
import { AtlasMark } from "@/components/layout/app-shell";
import { AtlasMapLazy } from "@/components/map/atlas-map-lazy";
import { Button } from "@/components/ui/button";
import { usePlaceIndex } from "@/features/destinations/hooks";
import { useCreateTrip } from "@/features/itineraries/hooks";
import { dayDate, tripSlugs } from "@/features/itineraries/operations";
import { decodeShare, fromShared, shareCodeFromHash, type SharedTrip } from "@/features/itineraries/share";
import { useTripMapData } from "@/features/itineraries/use-trip-map-data";
import { useTripRoutes } from "@/features/routing/hooks";
import { useIsDesktop } from "@/hooks/use-media-query";
import { boundsOf } from "@/lib/geo";
import { atlasMapMode } from "@/lib/maps/style";
import { useExploreStore, type MapFocus } from "@/stores/explore";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";

type State = { status: "loading" } | { status: "invalid" } | { status: "ready"; shared: SharedTrip };

/** Map focus keys are numbers; a new extent must get a new key. */
const hashKey = (text: string) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function SharedTripView() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    const read = async () => {
      const code = shareCodeFromHash(window.location.hash);
      const shared = code ? await decodeShare(code) : null;
      setState(shared ? { status: "ready", shared } : { status: "invalid" });
    };
    void read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  if (state.status === "loading") {
    return (
      <div className="grid h-dvh place-items-center text-muted">
        <LoaderCircle className="size-5 animate-spin" aria-label="Opening shared trip" />
      </div>
    );
  }
  if (state.status === "invalid") {
    return (
      <div className="grid h-dvh place-items-center p-6 text-center">
        <div>
          <p className="font-display text-3xl text-pine">This link doesn’t open a trip</p>
          <p className="mt-2 text-[13px] text-muted">It may have been cut short when it was copied. Ask for the link again.</p>
          <Button asChild variant="primary" className="mt-5">
            <Link href="/">Go to ATLAS</Link>
          </Button>
        </div>
      </div>
    );
  }
  return <SharedTrip shared={state.shared} />;
}

function SharedTrip({ shared }: { shared: SharedTrip }) {
  const router = useRouter();
  const desktop = useIsDesktop();
  const prefs = usePreferences();
  const { mapMode, terrain3d } = useExploreStore();
  const create = useCreateTrip();
  const trip = useMemo(() => fromShared(shared), [shared]);
  const places = usePlaceIndex(tripSlugs(trip));
  const { legs, stays } = useTripRoutes(trip, places);
  const overlay = useTripMapData(trip, legs, places, stays);
  const [selected, setSelected] = useState<string | null>(null);

  const bounds = boundsOf(overlay.stops.map((s) => s.coordinates));
  const boundsKey = bounds ? bounds.flat().join(",") : "";
  const focus = useMemo<MapFocus | null>(
    () => (bounds ? { kind: "bounds", bounds, maxZoom: 10, key: hashKey(boundsKey) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only when the stops' extent changes
    [boundsKey],
  );

  const end = trip.startDate ? dayDate(trip, trip.days.length - 1) : null;

  const saveCopy = () =>
    create.mutate(fromShared(shared), {
      onSuccess: (saved) => {
        toast({ title: "Saved to My Trips", description: "This copy is yours to change. The original stays as it was." });
        router.push(`/trips/${saved.id}`);
      },
    });

  return (
    <div className="flex min-h-dvh flex-col bg-paper md:h-dvh md:flex-row">
      <section className="flex min-h-0 flex-col md:w-[480px] md:flex-none md:border-r md:border-line print:w-full print:border-0">
        <header className="border-b border-line px-5 pb-4 pt-5">
          <div className="flex items-center gap-2 print:hidden">
            <Link href="/" className="flex items-center gap-2" aria-label="ATLAS home">
              <AtlasMark className="size-6" />
              <span className="font-display text-[18px] tracking-[0.06em] text-pine">ATLAS</span>
            </Link>
            <span className="ml-auto text-[11.5px] text-faint">Shared trip · read-only</span>
          </div>
          <h1 className="mt-3 font-display text-[34px] leading-tight text-pine">{trip.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" />
              {trip.startDate ? `${fmtDate(trip.startDate)} – ${fmtDate(end!)}` : "Dates not set"} · {trip.days.length} day
              {trip.days.length > 1 ? "s" : ""}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-3.5" />
              {trip.travelers} traveller{trip.travelers > 1 ? "s" : ""}
            </span>
          </p>
          <div className="mt-4 flex flex-wrap gap-2 print:hidden">
            <Button variant="primary" onClick={saveCopy} disabled={create.isPending}>
              {create.isPending ? <LoaderCircle className="animate-spin" /> : <Copy />} Save a copy to my trips
            </Button>
            <Button onClick={() => window.print()}>
              <Printer /> Print
            </Button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 scroll-thin print:overflow-visible">
          <ItineraryDocument trip={trip} places={places} legs={legs} stays={stays} unit={prefs.distanceUnit} />
        </div>
      </section>

      {desktop && (
        <section aria-label="Trip map" className="relative min-h-0 flex-1 print:hidden">
          <AtlasMapLazy
            places={[]}
            selectedSlug={selected}
            tripSlugs={overlay.slugs}
            onSelectPlace={setSelected}
            mode={atlasMapMode(mapMode, false)}
            terrain3d={terrain3d}
            focus={focus}
            stops={overlay.stops}
            stays={overlay.stays}
            routes={overlay.routes}
            routeLegend
            padding={{ top: 80, right: 80, bottom: 80, left: 80 }}
          />
        </section>
      )}
    </div>
  );
}
