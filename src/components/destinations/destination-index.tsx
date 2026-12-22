"use client";

import { Search } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CategoryFilters } from "@/components/explore/category-filters";
import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceSummary } from "@/features/destinations/summary";
import { normalize } from "@/lib/utils";
import type { Category, Country } from "@/types/domain";

export function DestinationIndex({ places, live, upcoming }: { places: PlaceSummary[]; live: Country[]; upcoming: Country[] }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [q, setQ] = useState("");

  const counts = useMemo(() => {
    const c: Partial<Record<Category, number>> = {};
    for (const p of places) c[p.category] = (c[p.category] ?? 0) + 1;
    return c;
  }, [places]);

  const countryNames = useMemo(() => new Map(live.map((c) => [c.code, c.name])), [live]);

  const filtered = useMemo(() => {
    const term = normalize(q);
    return places
      .filter((p) => !categories.length || categories.includes(p.category))
      .filter(
        (p) => !term || normalize(`${p.name} ${p.localName ?? ""} ${p.region} ${countryNames.get(p.countryCode) ?? ""}`).includes(term),
      )
      .sort((a, b) => a.editorialPriority - b.editorialPriority || b.popularity - a.popularity);
  }, [places, categories, q, countryNames]);

  const destinations = filtered.filter((p) => p.kind === "destination");
  const attractions = filtered.filter((p) => p.kind === "attraction");

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-6xl px-5 pb-28 pt-8 md:px-10 md:pt-12">
        <header className="max-w-2xl">
          <p className="eyebrow">
            {live.length > 3 ? `${live.length} countries` : live.map((c) => c.name).join(", ")} · {places.length} places
          </p>
          <h1 className="mt-1 font-display text-[44px] leading-none text-pine md:text-[56px]">Destinations</h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
            Every place is hand-picked, with coordinates from Wikidata and photography licensed from Wikimedia Commons. More countries are
            on the way.
          </p>
        </header>

        <div className="sticky top-0 z-10 -mx-2 mt-6 flex flex-col gap-2 bg-paper/95 px-2 py-3 backdrop-blur md:flex-row md:items-center">
          <label className="flex h-10 items-center gap-2 rounded-xl border border-line-strong bg-white/80 px-3 md:w-72">
            <Search className="size-4 text-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filter by name, region or country"
              aria-label="Filter destinations"
              className="h-full flex-1 bg-transparent text-[13.5px] focus:outline-none"
            />
          </label>
          <CategoryFilters
            selected={categories}
            counts={counts}
            onToggle={(c) => setCategories((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]))}
            onClear={() => setCategories([])}
          />
        </div>

        {filtered.length === 0 && <p className="mt-10 text-center text-[14px] text-muted">No places match these filters.</p>}

        {destinations.length > 0 && (
          <section className="mt-6">
            <h2 className="eyebrow mb-3">Cities, towns & villages</h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {destinations.map((p) => (
                <li key={p.slug}>
                  <PlaceCard place={p} large />
                </li>
              ))}
            </ul>
          </section>
        )}
        {attractions.length > 0 && (
          <section className="mt-10">
            <h2 className="eyebrow mb-3">Attractions & landscapes</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {attractions.map((p) => (
                <li key={p.slug}>
                  <PlaceCard place={p} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {upcoming.length > 0 && (
          <section className="mt-14 rounded-3xl bg-sage-50/70 p-6 md:p-8">
            <h2 className="font-display text-[28px] text-pine">Coming next</h2>
            <p className="mt-1 max-w-xl text-[13.5px] text-muted">
              The catalogue and data pipeline are built to extend country by country. These are next in line; their outlines are already on
              the map.
            </p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {upcoming.map((c) => (
                <li
                  key={c.code}
                  className="rounded-full border border-line-strong bg-white/70 px-3.5 py-1.5 text-[13px] font-semibold text-ink/70"
                >
                  {c.name}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function PlaceCard({ place, large }: { place: PlaceSummary; large?: boolean }) {
  const style = CATEGORY_STYLES[place.category];
  return (
    <Link
      href={`/destinations/${place.slug}`}
      className="group block overflow-hidden rounded-2xl border border-line bg-white/70 transition-shadow hover:shadow-[0_12px_30px_-14px_rgb(38_60_48/0.35)]"
    >
      <div className={large ? "relative h-44 bg-sage-50" : "relative h-32 bg-sage-50"}>
        {place.thumbUrl && (
          <Image
            src={place.thumbUrl}
            alt=""
            fill
            unoptimized
            sizes="400px"
            className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        )}
      </div>
      <div className="p-3.5">
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-faint">
          <CategoryIcon category={place.category} className="size-3" style={{ color: style.color }} />
          {place.settlementType ?? style.label} · {place.region}
        </p>
        <h3
          className={
            large ? "mt-1 font-display text-[24px] leading-tight text-pine" : "mt-1 font-display text-[19px] leading-tight text-pine"
          }
        >
          {place.name}
        </h3>
        {large && <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{place.summary}</p>}
      </div>
    </Link>
  );
}
