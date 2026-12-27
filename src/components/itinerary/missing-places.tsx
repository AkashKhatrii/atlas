"use client";

import { LoaderCircle, MapPinned } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PlaceSummary } from "@/features/destinations/summary";
import type { Trip } from "@/features/itineraries/types";
import type { MissingFitResult, MissingPlace } from "@/features/planning/missing-places";
import { cn } from "@/lib/utils";

function tripSignature(trip: Trip): string {
  return trip.days.map((day) => `${day.stay ?? ""}:${day.stops.map((stop) => stop.placeSlug).join(",")}`).join("|") + `|${(trip.preferences?.exclusions ?? []).join(",")}`;
}

export function MissingPlaces({
  trip,
  placesBySlug,
  onApply,
  onSelectPlace,
}: {
  trip: Trip;
  placesBySlug: Map<string, PlaceSummary>;
  onApply: (next: Trip) => void;
  onSelectPlace: (slug: string) => void;
}) {
  const signature = useMemo(() => tripSignature(trip), [trip]);
  const requestKey = `${trip.id}:${signature}`;
  const [reload, setReload] = useState(0);
  const activeKey = `${requestKey}:${reload}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [places, setPlaces] = useState<MissingPlace[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const checking = loadedKey !== activeKey;

  if (loadedKey !== null && loadedKey !== activeKey && selected.length) {
    setSelected([]);
  }

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/trips/missing-places", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "list", trip }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as { places?: MissingPlace[]; error?: string };
        if (!response.ok) throw new Error(payload.error || "The check could not be completed.");
        setPlaces(payload.places ?? []);
        setError(null);
        setLoadedKey(activeKey);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setPlaces([]);
        setError(cause instanceof Error ? cause.message : "The check could not be completed.");
        setLoadedKey(activeKey);
      });
    return () => controller.abort();
    // Refresh from the stops present when the trip page opens or the itinerary changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  const addSelected = async () => {
    if (!selected.length) return;
    setAdding(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/trips/missing-places", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "fit", trip, slugs: selected }),
      });
      const payload = (await response.json()) as MissingFitResult & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Those places could not be added.");
      if (payload.added.length) onApply(payload.trip);
      const notes = [
        payload.added.length ? `Added ${payload.added.length} place${payload.added.length === 1 ? "" : "s"}.` : "No selected place could be added.",
        ...payload.dropped.map((item) => item.why),
        ...payload.rejected.map((item) => `${item.name}: ${item.why}`),
      ];
      setResult(notes.join(" "));
      if (!payload.added.length) setReload((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Those places could not be added.");
    } finally {
      setAdding(false);
    }
  };

  if (!checking && !adding && !error && places.length === 0 && !result) return null;

  return (
    <section aria-label="Missing must-visit places" className="border-b border-line px-4 py-3">
      <div className="flex items-start gap-2">
        <MapPinned className="mt-0.5 size-4 text-forest" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold text-ink">Must-visit places not on this trip</h2>
          {checking && (
            <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
              <LoaderCircle className="size-3.5 animate-spin" /> Checking which headline sights are missing…
            </p>
          )}
          {adding && (
            <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
              <LoaderCircle className="size-3.5 animate-spin" /> Fitting the selected places onto the trip…
            </p>
          )}
          {!checking && error && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <p className="text-[12.5px] text-danger">{error}</p>
              <Button size="sm" variant="secondary" onClick={() => setReload((value) => value + 1)}>
                Try again
              </Button>
            </div>
          )}
          {!checking && places.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {places.map((place) => {
                const checked = selected.includes(place.slug);
                const summary = placesBySlug.get(place.slug);
                return (
                  <li key={place.slug}>
                    <div className={cn("flex items-start gap-2 rounded-[10px] px-1 py-1 hover:bg-sage-50", checked && "bg-sage-50")}>
                      <input
                        type="checkbox"
                        className="mt-3"
                        aria-label={`Select ${place.name}`}
                        checked={checked}
                        disabled={adding}
                        onChange={() => {
                          setSelected((current) => (current.includes(place.slug) ? current.filter((slug) => slug !== place.slug) : [...current, place.slug]));
                          onSelectPlace(place.slug);
                        }}
                      />
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-start gap-2 text-left"
                        onClick={() => onSelectPlace(place.slug)}
                      >
                        <span className="relative mt-0.5 size-12 shrink-0 overflow-hidden rounded-[8px] bg-sage-50">
                          {summary?.thumbUrl && <Image src={summary.thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[13px] font-semibold text-ink">{place.name}</span>
                          <span className="block text-[12.5px] text-muted">
                            {place.why} Visit from {place.fromName}.
                          </span>
                        </span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {!checking && places.length > 0 && (
            <Button size="sm" className="mt-2" disabled={!selected.length || adding} onClick={() => void addSelected()}>
              Add selected places
            </Button>
          )}
          {result && <p className="mt-2 text-[12.5px] text-ink">{result}</p>}
        </div>
      </div>
    </section>
  );
}
