"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import { searchQuery, useOpenDataSearch, useSearch } from "@/features/destinations/hooks";
import type { PlaceSummary } from "@/features/destinations/summary";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast";

/** Inline "add a place to this day" search. */
export function AddPlaceInline({
  onAdd,
  suggestions,
  suggestionLabel,
}: {
  onAdd: (slug: string) => void;
  suggestions: PlaceSummary[];
  suggestionLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const listId = useId();
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 120);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isFetching, isPlaceholderData } = useSearch(debounced, []);
  const openData = useOpenDataSearch(debounced);
  // Wikipedia results go after curated ones, so they never shift what's already highlighted.
  const results = debounced ? [...(data?.places ?? []).slice(0, 6), ...(openData.data ?? []).slice(0, 4)] : suggestions.slice(0, 6);
  // Results only reflect what's typed once the debounce and request have settled.
  const settled = debounced === q.trim() && (!debounced || (!isFetching && !isPlaceholderData));

  const add = (slug: string) => {
    onAdd(slug);
    setQ("");
    setDebounced("");
    setOpen(false);
  };

  /** Enter before the debounced results arrive: search for exactly what's typed and take the top match. */
  const addTopMatch = async () => {
    const term = q.trim();
    try {
      const { places } = await qc.fetchQuery(searchQuery(term, []));
      if (places[0] && ref.current?.value.trim() === term) add(places[0].slug);
    } catch (error) {
      toast({ tone: "error", title: "Search failed", description: (error as Error).message });
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setActive(0);
          setTimeout(() => ref.current?.focus(), 0);
        }}
        className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-[12.5px] font-semibold text-faint transition-colors hover:bg-sage-50/70 hover:text-pine"
      >
        <Plus className="size-3.5" /> Add a place
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-line-strong bg-white/90 p-1.5">
      <div className="flex items-center gap-2 px-1.5">
        <Search className="size-3.5 text-faint" />
        <input
          ref={ref}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (settled && results[active]) add(results[active].slug);
              else if (!settled) void addTopMatch();
            }
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Search a place to add…"
          aria-label="Search a place to add"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results[active] ? `${listId}-${results[active].slug}` : undefined}
          className="h-8 flex-1 bg-transparent text-[13px] focus:outline-none"
        />
      </div>
      {results.length > 0 && (
        <div className="mt-1 border-t border-line pt-1">
          {!debounced && (
            <p id={`${listId}-label`} className="px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">
              {suggestionLabel}
            </p>
          )}
          <ul id={listId} role="listbox" aria-label={debounced ? `Places matching ${debounced}` : suggestionLabel}>
            {results.map((p, i) => (
              <li
                key={p.slug}
                id={`${listId}-${p.slug}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => add(p.slug)}
                onMouseMove={() => active !== i && setActive(i)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]",
                  i === active && "bg-sage-50",
                )}
              >
                <CategoryIcon category={p.category} className="size-3.5" style={{ color: CATEGORY_STYLES[p.category].color }} />
                <span className="flex-1 truncate font-semibold">{p.name}</span>
                {p.openData ? (
                  <span className="max-w-[45%] truncate text-[11px] text-faint" title="From Wikipedia, not curated by ATLAS">
                    Wikipedia · {p.region}
                  </span>
                ) : (
                  <span className="truncate text-[11.5px] text-faint">{p.region}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {debounced && openData.isFetching && <p className="px-2 py-1.5 text-[11.5px] text-faint">Searching Wikipedia…</p>}
      {debounced && settled && !openData.isFetching && results.length === 0 && (
        <p className="px-2 py-2 text-[12px] text-faint">
          No places match “{debounced}”{openData.isError ? ". Wikipedia search is unavailable right now." : "."}
        </p>
      )}
    </div>
  );
}
