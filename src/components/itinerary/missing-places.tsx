"use client";

import { ChevronDown, LoaderCircle, MapPinned } from "lucide-react";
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
  const [open, setOpen] = useState(false);
  // AI-picked extras cost a provider call, so they wait until the section is first opened.
  const [extras, setExtras] = useState(false);
  const activeKey = `${requestKey}:${reload}:${extras ? "extras" : "headlines"}`;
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
    // While editing, wait for a pause so each drag or tweak doesn't spend an AI call.
    const delay = extras && loadedKey?.endsWith(":extras") ? 1500 : 0;
    const timer = setTimeout(() => {
      void fetch("/api/trips/missing-places", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "list", trip, extras }),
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
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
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

  const summary = checking
    ? "Checking which headline sights are missing…"
    : adding
      ? "Fitting the selected places onto the trip…"
      : places.length
        ? `${places.length} place${places.length === 1 ? "" : "s"}${selected.length ? ` · ${selected.length} selected` : ""}`
        : error
          ? "The check could not be completed"
          : "Places updated";

  return (
    <section aria-label="Missing must-visit places" className="border-b border-line px-4 py-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setExtras(true);
        }}
        className="flex min-h-11 w-full items-center gap-2 rounded-[10px] py-1 text-left"
      >
        <MapPinned className="size-4 shrink-0 text-forest" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-ink">Must-visit places not on this trip</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-muted">
            {(checking || adding) && <LoaderCircle className="size-3.5 animate-spin" aria-hidden />}
            {summary}
          </span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {!checking && error && (
        <div className="mt-1 flex flex-wrap items-center gap-2 pl-6">
          <p className="text-[12.5px] text-danger">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => setReload((value) => value + 1)}>
            Try again
          </Button>
        </div>
      )}
      {open && (
        <div className="pb-1 pl-6">
          {!checking && places.length > 0 && (
            <ul className="mt-1 space-y-1">
              {places.map((place) => {
                const checked = selected.includes(place.slug);
                const placeSummary = placesBySlug.get(place.slug);
                const inputId = `missing-${place.slug}`;
                return (
                  <li key={place.slug}>
                    <div className={cn("flex items-start gap-1 rounded-[10px] pr-1 hover:bg-sage-50", checked && "bg-sage-50")}>
                      <label htmlFor={inputId} className="grid size-11 shrink-0 cursor-pointer place-items-center">
                        <input
                          id={inputId}
                          type="checkbox"
                          className="size-5 accent-forest"
                          aria-label={`Select ${place.name}`}
                          checked={checked}
                          disabled={adding}
                          onChange={() => {
                            setSelected((current) => (current.includes(place.slug) ? current.filter((slug) => slug !== place.slug) : [...current, place.slug]));
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-start gap-2 py-1.5 text-left"
                        onClick={() => onSelectPlace(place.slug)}
                      >
                        <span className="relative mt-0.5 size-12 shrink-0 overflow-hidden rounded-[8px] bg-sage-50">
                          {placeSummary?.thumbUrl && <Image src={placeSummary.thumbUrl} alt="" fill unoptimized sizes="48px" className="object-cover" />}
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
        </div>
      )}
      {result && <p className="mt-1 pl-6 text-[12.5px] text-ink">{result}</p>}
    </section>
  );
}
