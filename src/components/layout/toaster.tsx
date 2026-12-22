"use client";

import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useToasts } from "@/stores/toast";
import { cn } from "@/lib/utils";

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-1/2 z-[70] flex w-[min(92vw,380px)] -translate-x-1/2 flex-col gap-2 max-md:bottom-20"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            role={t.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-xl px-4 py-3 text-[13px] shadow-[0_10px_30px_-8px_rgb(38_60_48/0.45)]",
              t.tone === "error" ? "bg-[#4a2a24] text-[#fbeee9] dark:bg-[#3a1f1a] dark:ring-1 dark:ring-[#e58a77]/30" : "bg-pine text-paper",
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t.title}</p>
              {t.description && <p className="mt-0.5 text-[12px] opacity-80">{t.description}</p>}
            </div>
            {t.action && (
              <button
                type="button"
                className="shrink-0 rounded-md px-2 py-0.5 text-[12px] font-bold text-sand hover:bg-white/10"
                onClick={() => {
                  t.action?.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" aria-label="Dismiss" className="shrink-0 opacity-60 hover:opacity-100" onClick={() => dismiss(t.id)}>
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
