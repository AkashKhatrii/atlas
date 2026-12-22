import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "bg-sage-50 text-forest",
        outline: "border border-line-strong text-muted",
        live: "bg-[var(--tint-live-bg)] text-[var(--tint-live-fg)]",
        demo: "bg-sand-50 text-demo",
        estimate: "bg-[var(--tint-estimate-bg)] text-[var(--tint-estimate-fg)]",
        user: "bg-[var(--tint-user-bg)] text-[var(--tint-user-fg)]",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
