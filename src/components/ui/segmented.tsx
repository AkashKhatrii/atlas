"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  className?: string;
  size?: "sm" | "md";
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-[10px] bg-sage-50/80 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-[8px] font-semibold text-muted transition-colors [&_svg]:size-3.5",
            size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[12.5px]",
            value === o.value ? "bg-white text-pine shadow-[0_1px_2px_rgb(38_60_48/0.12)] dark:bg-[var(--sage-hover)] dark:shadow-[0_1px_0_rgb(255_255_255/0.06)_inset,0_1px_3px_rgb(0_0_0/0.4)]" : "hover:text-pine",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
