"use client";

import { CategoryIcon } from "@/components/map/category-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import { cn } from "@/lib/utils";
import { CATEGORIES, type Category } from "@/types/domain";

export function CategoryFilters({
  selected,
  onToggle,
  onClear,
  counts,
  className,
}: {
  selected: Category[];
  onToggle: (c: Category) => void;
  onClear: () => void;
  counts?: Partial<Record<Category, number>>;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Filter by category" className={cn("flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]", className)}>
      <button
        type="button"
        onClick={onClear}
        aria-pressed={selected.length === 0}
        className={cn(
          "floating h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold transition-colors",
          selected.length === 0 ? "!bg-pine !text-paper" : "text-muted hover:text-pine",
        )}
      >
        All
      </button>
      {CATEGORIES.map((c) => {
        const on = selected.includes(c);
        return (
          <button
            key={c}
            type="button"
            onClick={() => onToggle(c)}
            aria-pressed={on}
            className={cn(
              "floating flex h-8 shrink-0 items-center gap-1.5 rounded-full pl-2 pr-3 text-[12px] font-semibold transition-colors",
              on ? "!bg-white text-pine ring-1 ring-forest/40" : "text-muted hover:text-pine",
            )}
          >
            <span
              className="grid size-5 place-items-center rounded-full text-white"
              style={{ background: CATEGORY_STYLES[c].color, opacity: on || selected.length === 0 ? 1 : 0.55 }}
            >
              <CategoryIcon category={c} className="size-3" strokeWidth={2.4} />
            </span>
            {CATEGORY_STYLES[c].plural}
            {counts?.[c] !== undefined && <span className="text-faint">{counts[c]}</span>}
          </button>
        );
      })}
    </div>
  );
}
