"use client";

import { Plane, Sparkles } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn, normalize } from "@/lib/utils";
import type { Country } from "@/types/domain";

const MAX_SUGGESTIONS = 6;

/** Countries whose name (or code) matches what was typed; prefix matches and curated countries first. */
export function matchCountries(countries: Country[], query: string): Country[] {
  const q = normalize(query.trim());
  if (!q) return [];
  return countries
    .map((c) => {
      const name = normalize(c.name);
      const rank = name.startsWith(q) ? 0 : name.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : -1;
      return { c, rank: rank === -1 && q.length === 2 && c.code.toLowerCase() === q ? 0 : rank };
    })
    .filter((m) => m.rank >= 0)
    .sort((a, b) => a.rank - b.rank || Number(b.c.status === "live") - Number(a.c.status === "live") || a.c.name.localeCompare(b.c.name))
    .slice(0, MAX_SUGGESTIONS)
    .map((m) => m.c);
}

export function TravelBar({
  countries,
  onTravel,
  className,
}: {
  countries: Country[];
  onTravel: (country: Country) => void;
  className?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const suggestions = useMemo(() => matchCountries(countries, q), [countries, q]);
  // The country the button will travel to: an exact name, or the single remaining suggestion.
  const chosen = countries.find((c) => normalize(c.name) === normalize(q.trim())) ?? (suggestions.length === 1 ? suggestions[0] : null);
  const showList = open && suggestions.length > 0 && !(chosen && normalize(chosen.name) === normalize(q.trim()));

  const pick = (c: Country) => {
    setQ(c.name);
    setOpen(false);
    inputRef.current?.focus();
  };

  const travel = () => {
    const target = chosen ?? suggestions[0];
    if (!target) return;
    setQ(target.name);
    setOpen(false);
    onTravel(target);
  };

  return (
    <form
      role="search"
      aria-label="Plan by country"
      onSubmit={(e) => {
        e.preventDefault();
        if (showList) pick(suggestions[active] ?? suggestions[0]);
        else travel();
      }}
      className={cn("floating relative flex items-center gap-2 rounded-2xl p-1.5 pl-4", className)}
    >
      <Plane className="size-4 shrink-0 text-forest" aria-hidden />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % suggestions.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="Where do you want to travel?"
        aria-label="Where do you want to travel?"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className="h-10 min-w-0 flex-1 bg-transparent text-[14.5px] font-medium text-ink outline-none placeholder:text-muted"
      />
      <Button type="button" variant="primary" onClick={travel} disabled={!chosen && !suggestions.length} className="h-10 rounded-xl px-5">
        Travel
      </Button>

      {showList && (
        <ul id={listId} role="listbox" aria-label="Countries" className="panel absolute inset-x-0 bottom-full mb-2 overflow-hidden p-1.5">
          {suggestions.map((c, i) => (
            <li
              key={c.code}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] text-ink",
                i === active && "bg-sage-50 text-pine",
              )}
            >
              <span className="w-6 text-[11px] font-bold tracking-wide text-faint">{c.code}</span>
              <span className="flex-1 font-semibold">{c.name}</span>
              {c.status === "live" ? (
                <span className="flex items-center gap-1 text-[11px] font-semibold text-forest">
                  <Sparkles className="size-3" /> Curated
                </span>
              ) : (
                <span className="text-[11px] text-faint">Coming soon</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
