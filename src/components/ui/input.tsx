import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-9 w-full rounded-[10px] border border-line-strong bg-white/80 px-3 text-[13px] text-ink placeholder:text-faint transition-colors focus:border-forest/50 focus:bg-white focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-sage/40",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "w-full resize-none rounded-[10px] border border-line-strong bg-white/80 px-3 py-2 text-[13px] text-ink placeholder:text-faint focus:border-forest/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sage/40",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full appearance-none rounded-[10px] border border-line-strong bg-white/80 bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%236a7466%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_10px_center] bg-no-repeat pl-3 pr-8 text-[13px] text-ink focus:border-forest/50 focus:outline-none focus:ring-2 focus:ring-sage/40",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("mb-1.5 block text-xs font-semibold text-muted", className)} {...props} />;
}
