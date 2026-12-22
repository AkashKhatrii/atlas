"use client";

import { ChevronDown, ChevronUp, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { useIsDesktop } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

/**
 * Contextual panel: a right-side card on desktop (map stays visible), a
 * bottom sheet on mobile.
 */
export function SideSheet({
  open,
  onClose,
  children,
  label,
  width = 420,
  headerExtra,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
  width?: number;
  headerExtra?: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [expanded, setExpanded] = useState(false);

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="sheet"
          aria-label={label}
          initial={desktop ? { x: 24, opacity: 0 } : { y: "100%" }}
          animate={desktop ? { x: 0, opacity: 1 } : { y: 0 }}
          exit={desktop ? { x: 24, opacity: 0 } : { y: "100%" }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
          className={cn(
            "panel absolute z-20 flex flex-col overflow-hidden",
            desktop
              ? "bottom-3 right-3 top-3"
              : cn(
                  "inset-x-0 bottom-14 rounded-b-none transition-[height] duration-300",
                  expanded ? "h-[calc(100dvh-7.5rem)]" : "h-[58dvh]",
                ),
          )}
          style={desktop ? { width } : undefined}
        >
          <div className="absolute right-3 top-3 z-10 flex gap-1.5">
            {headerExtra}
            {!desktop && (
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                aria-label={expanded ? "Collapse panel" : "Expand panel"}
                className="grid size-8 place-items-center rounded-full bg-white/90 text-pine shadow-sm backdrop-blur hover:bg-white"
              >
                {expanded ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className="grid size-8 place-items-center rounded-full bg-white/90 text-pine shadow-sm backdrop-blur hover:bg-white"
            >
              <X className="size-4" />
            </button>
          </div>
          {!desktop && <div className="absolute left-1/2 top-1.5 z-10 h-1 w-10 -translate-x-1/2 rounded-full bg-white/80" />}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-thin">{children}</div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
