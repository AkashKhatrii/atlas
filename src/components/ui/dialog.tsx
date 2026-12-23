"use client";

import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <D.Portal>
      <D.Overlay className="atlas-fade fixed inset-0 z-50 bg-pine/25 backdrop-blur-[2px]" />
      <D.Content
        className={cn(
          "atlas-enter panel fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-6 focus:outline-none",
          className,
        )}
      >
        <div className="mb-4 pr-8">
          <D.Title className="font-display text-2xl text-pine">{title}</D.Title>
          {description ? (
            <D.Description className="mt-1 text-[13px] text-muted">{description}</D.Description>
          ) : (
            <D.Description className="sr-only">{title}</D.Description>
          )}
        </div>
        {children}
        <D.Close className="absolute right-4 top-4 rounded-md p-1.5 text-muted hover:bg-sage-50 hover:text-pine" aria-label="Close">
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}
