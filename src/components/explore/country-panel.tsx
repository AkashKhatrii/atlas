"use client";

import { ArrowDown, ArrowUpRight, Check, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SideSheet } from "@/components/layout/side-sheet";
import { AddPlacesMenu } from "@/components/itinerary/add-places-menu";
import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceSummary } from "@/features/destinations/summary";
import { cn } from "@/lib/utils";
import type { Category, Country } from "@/types/domain";

/** North to south, so the list reads like the map. */
export const northToSouth = (a: PlaceSummary, b: PlaceSummary) => b.coordinates.lat - a.coordinates.lat;

export function CountryPanel({
  country,
  places,
  categories,
  onClose,
  onSelectPlace,
  onHoverPlace,
}: {
  country: Country | null;
  places: PlaceSummary[];
  categories: Category[];
  onClose: () => void;
  onSelectPlace: (p: PlaceSummary) => void;
  onHoverPlace?: (slug: string | null) => void;
}) {
  const inCountry = useMemo(
    () => (country ? places.filter((p) => p.countryCode === country.code && !p.openData).sort(northToSouth) : []),
    [country, places],
  );
  const filtered = categories.length ? inCountry.filter((p) => categories.includes(p.category)) : inCountry;
  // Picks are kept per country; switching countries starts a fresh selection.
  const [picked, setPicked] = useState<{ code: string | null; slugs: string[] }>({ code: null, slugs: [] });
  const chosen = picked.code === country?.code ? picked.slugs : [];
  const chosenSet = new Set(chosen);
  const visibleChosen = filtered.filter((p) => chosenSet.has(p.slug));
  const allChosen = filtered.length > 0 && visibleChosen.length === filtered.length;

  const setChosen = (slugs: string[]) => setPicked({ code: country?.code ?? null, slugs });
  const toggle = (slug: string) => setChosen(chosenSet.has(slug) ? chosen.filter((s) => s !== slug) : [...chosen, slug]);
  const toggleAll = () => {
    const visible = new Set(filtered.map((p) => p.slug));
    setChosen(allChosen ? chosen.filter((s) => !visible.has(s)) : [...new Set([...chosen, ...visible])]);
  };
  // Trips get the places in map order, north to south, whatever order they were ticked in.
  const ordered = inCountry.filter((p) => chosenSet.has(p.slug)).map((p) => p.slug);

  return (
    <SideSheet
      open={Boolean(country)}
      onClose={onClose}
      label={`${country?.name ?? "Country"} overview`}
      width={380}
      scrollKey={country ? `country:${country.code}` : undefined}
    >
      {country && (
        <div className="flex min-h-full flex-col">
          <div className="px-5 pt-6">
            <p className="eyebrow">{country.status === "live" ? "Curated region" : "Coming soon"}</p>
            <h2 className="font-display mt-2 text-[38px] leading-none text-pine">{country.name}</h2>
          </div>

          {country.status === "live" ? (
            <>
              <div className="px-5">
                <p className="mt-3 text-[13.5px] leading-relaxed text-muted">
                  {inCountry.length} curated places with verified coordinates, licensed photography and practical guidance. Tick the ones
                  you want and add them to a trip.
                  {categories.length > 0 && ` Showing ${filtered.length} matching your filters.`}
                </p>
                <Link
                  href={`/start?country=${country.code}`}
                  className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-white/70 px-3.5 py-2.5 text-[13px] text-ink hover:border-forest/40"
                >
                  <Sparkles className="size-4 text-forest" />
                  <span className="flex-1">
                    <span className="font-semibold">Plan a trip in {country.name}</span>
                    <span className="block text-[12px] text-muted">A day-by-day draft from four quick questions</span>
                  </span>
                  <ArrowUpRight className="size-4 text-faint" />
                </Link>
                {filtered.length > 0 && (
                  <div className="mt-5 flex items-center justify-between">
                    <h3 className="eyebrow flex items-center gap-1.5">
                      All places <span className="font-medium normal-case tracking-normal text-faint">· north to south</span>
                      <ArrowDown className="size-3 text-faint" aria-hidden />
                    </h3>
                    <button type="button" onClick={toggleAll} className="text-[12px] font-semibold text-forest hover:text-pine">
                      {allChosen ? "Clear all" : "Select all"}
                    </button>
                  </div>
                )}
              </div>
              <ul className="mt-2 grid gap-0.5 px-3 pb-4" aria-label={`Places in ${country.name}, north to south`}>
                {filtered.map((p) => (
                  <PlaceRow
                    key={p.slug}
                    place={p}
                    checked={chosenSet.has(p.slug)}
                    onToggle={() => toggle(p.slug)}
                    onOpen={() => onSelectPlace(p)}
                    onHover={onHoverPlace}
                  />
                ))}
              </ul>
              {filtered.length === 0 && <p className="px-5 text-[13px] text-muted">No places match the selected categories.</p>}
              <div className="sticky bottom-0 mt-auto border-t border-line bg-white/95 px-4 py-3 backdrop-blur">
                <AddPlacesMenu slugs={ordered} newTripName={`${country.name} trip`} onAdded={() => setChosen([])} className="w-full" />
              </div>
            </>
          ) : (
            <div className="mt-4 space-y-3 px-5 pb-8 text-[13.5px] leading-relaxed text-muted">
              <p>
                We haven’t curated {country.name} yet. ATLAS adds countries one at a time so every place has verified coordinates, licensed
                photos and reviewed travel guidance.
              </p>
              <p>Search still finds places here from Wikipedia and Wikidata, and you can add those to a trip from their page.</p>
            </div>
          )}
        </div>
      )}
    </SideSheet>
  );
}

function PlaceRow({
  place: p,
  checked,
  onToggle,
  onOpen,
  onHover,
}: {
  place: PlaceSummary;
  checked: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onHover?: (slug: string | null) => void;
}) {
  return (
    <li
      className={cn("group flex items-center gap-1 rounded-xl pl-1.5 transition-colors", checked ? "bg-sage-50" : "hover:bg-sage-50/60")}
      onMouseEnter={() => onHover?.(p.slug)}
      onMouseLeave={() => onHover?.(null)}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`Select ${p.name}`}
        onClick={onToggle}
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-md border transition-colors",
          checked ? "border-forest bg-forest text-paper" : "border-line-strong bg-white text-transparent hover:border-forest",
        )}
      >
        <Check className="size-3.5" strokeWidth={3} />
      </button>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 p-1.5 pr-3 text-left">
        <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-sage-50">
          {p.thumbUrl && <Image src={p.thumbUrl} alt="" fill unoptimized sizes="44px" className="object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold text-ink">{p.name}</span>
          <span className="flex items-center gap-1 truncate text-[12px] text-muted">
            <CategoryIcon category={p.category} className="size-3" style={{ color: CATEGORY_STYLES[p.category].color }} />
            {p.settlementType ? p.settlementType[0].toUpperCase() + p.settlementType.slice(1) : CATEGORY_STYLES[p.category].label}
            {" · "}
            {p.region}
          </span>
        </span>
        <ArrowUpRight className="size-4 shrink-0 text-faint group-hover:text-pine" aria-label={`Open ${p.name}`} />
      </button>
    </li>
  );
}
