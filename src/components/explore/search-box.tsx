"use client";

import { BookOpen, Globe, LoaderCircle, Search, X } from "lucide-react";
import Image from "next/image";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import { useOpenDataSearch, useSearch } from "@/features/destinations/hooks";
import type { PlaceSummary } from "@/features/destinations/summary";
import { cn } from "@/lib/utils";
import type { Country } from "@/types/domain";

type Result = { type: "place"; place: PlaceSummary } | { type: "country"; country: Country };

export function SearchBox({
  onSelectPlace,
  onSelectCountry,
  className,
}: {
  onSelectPlace: (p: PlaceSummary) => void;
  onSelectCountry: (c: Country) => void;
  className?: string;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 140);
    return () => clearTimeout(t);
  }, [q]);

  // "/" focuses search, like most map apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { data, isFetching, isError } = useSearch(debounced, []);
  const openData = useOpenDataSearch(debounced);
  const results: Result[] = [
    ...(data?.countries ?? []).map((country) => ({ type: "country" as const, country })),
    ...(data?.places ?? []).map((place) => ({ type: "place" as const, place })),
    ...(openData.data ?? []).map((place) => ({ type: "place" as const, place })),
  ];
  const firstOpenData = results.findIndex((r) => r.type === "place" && r.place.openData);
  const searchingOpenData = openData.isFetching && debounced.length >= 3;
  const showList = open && debounced.length > 0;

  const choose = (r: Result) => {
    if (r.type === "place") onSelectPlace(r.place);
    else onSelectCountry(r.country);
    setOpen(false);
    setQ("");
    inputRef.current?.blur();
  };

  return (
    <div className={cn("relative", className)}>
      <div className="floating flex h-11 items-center gap-2 rounded-xl pl-3.5 pr-2">
        <Search className="size-4 shrink-0 text-muted" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              choose(results[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder="Search places, lakes, mountains…"
          aria-label="Search destinations"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-ink placeholder:font-normal placeholder:text-faint focus:outline-none"
        />
        {(isFetching || searchingOpenData) && <LoaderCircle className="size-4 animate-spin text-faint" />}
        {q ? (
          <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="rounded-md p-1 text-faint hover:text-pine">
            <X className="size-4" />
          </button>
        ) : (
          <kbd className="hidden rounded-md border border-line-strong px-1.5 py-0.5 text-[10px] font-semibold text-faint md:block">/</kbd>
        )}
      </div>

      {showList && (
        <ul id={listId} role="listbox" className="panel absolute inset-x-0 top-[52px] z-30 max-h-[60vh] overflow-y-auto p-1.5 scroll-thin">
          {isError && <li className="px-3 py-3 text-[13px] text-danger">Search is unavailable right now.</li>}
          {!isError && results.length === 0 && !isFetching && !searchingOpenData && (
            <li className="px-3 py-3 text-[13px] text-muted">
              No places match “{debounced}”.
              {debounced.length < 3 && " Type a few more letters to search Wikipedia too."}
            </li>
          )}
          {results.map((r, i) => (
            <Fragment key={r.type === "place" ? r.place.slug : r.country.code}>
              {i === firstOpenData && <OpenDataHeading first={i === 0} />}
              <li
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(r)}
                onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2", i === active && "bg-sage-50")}
              >
                {r.type === "place" ? (
                  <>
                    {r.place.openData && r.place.thumbUrl ? (
                      <span className="relative size-8 shrink-0 overflow-hidden rounded-full bg-sage-50">
                        <Image src={r.place.thumbUrl} alt="" fill unoptimized sizes="32px" className="object-cover" />
                      </span>
                    ) : (
                      <span
                        className="grid size-8 shrink-0 place-items-center rounded-full text-white"
                        style={{ background: CATEGORY_STYLES[r.place.category].color }}
                      >
                        <CategoryIcon category={r.place.category} className="size-4" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-ink">{r.place.name}</span>
                      <span className="block truncate text-[12px] text-muted">
                        {r.place.openData
                          ? r.place.region || "Place on Wikipedia"
                          : `${CATEGORY_STYLES[r.place.category].label} · ${r.place.region}`}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sage-50 text-forest">
                      <Globe className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold text-ink">{r.country.name}</span>
                      <span className="block text-[12px] text-muted">
                        {r.country.status === "live" ? "Country · explore destinations" : "Country · coming soon"}
                      </span>
                    </span>
                  </>
                )}
              </li>
            </Fragment>
          ))}
          {firstOpenData === -1 && searchingOpenData && (
            <li role="presentation" className="flex items-center gap-2 px-3 py-2.5 text-[12px] text-faint">
              <LoaderCircle className="size-3.5 animate-spin" /> Searching Wikipedia…
            </li>
          )}
          {openData.isError && (
            <li role="presentation" className="px-3 py-2.5 text-[12px] text-muted">
              Wikipedia search is unavailable right now, so only ATLAS places are shown.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function OpenDataHeading({ first }: { first: boolean }) {
  return (
    <li
      role="presentation"
      className={cn(
        "flex items-center gap-1.5 px-2.5 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-faint",
        first ? "pt-1.5" : "mt-1 border-t border-line pt-2.5",
      )}
    >
      <BookOpen className="size-3" /> From Wikipedia · not curated
    </li>
  );
}
