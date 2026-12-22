"use client";

import { ArrowUp, Check, ChevronDown, Info, LoaderCircle, RotateCcw, Sparkles, Wrench, X } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { applyProposal, useAssistantEngine, useChatStore, useSendMessage, type ChatEntry } from "@/features/ai/hooks";
import type { AssistantProposal } from "@/features/ai/types";
import { useTrip, useTripEditor } from "@/features/itineraries/hooks";
import { CHECKOUT_MINUTES } from "@/features/itineraries/stays";
import { useIsDesktop } from "@/hooks/use-media-query";
import { formatDuration } from "@/lib/units";
import { cn, uid } from "@/lib/utils";
import { useExploreStore } from "@/stores/explore";
import { usePreferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";

const SUGGESTIONS = [
  "What should a first-time visitor do here?",
  "Research this destination and explain the main areas",
  "Estimate my trip budget",
  "Optimise my itinerary order",
  "Suggest a dinner area with a view",
];

const ENGINE_COPY = {
  anthropic: { label: "Claude", help: "Answers use Anthropic Claude with ATLAS's catalogue, routing and budget tools." },
  openai: { label: "OpenAI", help: "Answers use OpenAI with ATLAS's catalogue, routing and budget tools." },
  deepseek: { label: "DeepSeek", help: "Answers use DeepSeek with ATLAS's catalogue, routing and budget tools." },
  offline: {
    label: "Offline mode",
    help: "No AI key is configured, so a built-in rule-based assistant answers using the same catalogue, routing and budget tools. It understands simpler requests.",
  },
} as const;

export function AssistantPanel() {
  const { assistantOpen, setAssistantOpen } = useExploreStore();
  const desktop = useIsDesktop();

  return (
    <AnimatePresence initial={false}>
      {assistantOpen && (
        <motion.aside
          key="assistant"
          aria-label="Travel assistant"
          initial={desktop ? { width: 0, opacity: 0 } : { y: "100%" }}
          animate={desktop ? { width: 380, opacity: 1 } : { y: 0 }}
          exit={desktop ? { width: 0, opacity: 0 } : { y: "100%" }}
          transition={{ type: "spring", stiffness: 380, damping: 38 }}
          className={cn(
            "z-40 flex flex-col overflow-hidden bg-paper",
            desktop ? "relative shrink-0 border-l border-line" : "fixed inset-x-0 bottom-14 top-0 rounded-b-none",
          )}
        >
          <div className="flex h-full w-full flex-col md:w-[380px]">
            <AssistantBody onClose={() => setAssistantOpen(false)} />
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function AssistantBody({ onClose }: { onClose: () => void }) {
  const { entries, push, clear } = useChatStore();
  const { activeTripId, currency } = usePreferences();
  const { data: trip } = useTrip(activeTripId);
  const send = useSendMessage();
  const { data: engine } = useAssistantEngine(true);
  const [input, setInput] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [entries.length, send.isPending]);
  useEffect(() => inputRef.current?.focus(), []);

  const submit = (text: string) => {
    const content = text.trim();
    if (!content || send.isPending) return;
    const history = [...entries.filter((e) => !e.error), { id: uid(), role: "user" as const, content }].map((e) => ({
      role: e.role,
      content: e.content,
    }));
    push({ id: uid(), role: "user", content });
    setInput("");
    send.mutate({ history, trip: trip ?? null, currency });
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="grid size-8 place-items-center rounded-full bg-pine text-paper">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[20px] leading-none text-pine">Assistant</h2>
          <p className="mt-0.5 truncate text-[11.5px] text-muted">{trip ? `Planning “${trip.name}”` : "No trip selected"}</p>
        </div>
        {engine && (
          <Tooltip content={ENGINE_COPY[engine].help}>
            <span tabIndex={0} className="ml-auto inline-flex">
              <Badge tone={engine === "offline" ? "demo" : "neutral"}>{ENGINE_COPY[engine].label}</Badge>
            </span>
          </Tooltip>
        )}
        {entries.length > 0 && (
          <Tooltip content="New conversation">
            <button
              type="button"
              aria-label="New conversation"
              onClick={clear}
              className={cn("grid size-8 place-items-center rounded-md text-muted hover:bg-sage-50 hover:text-pine", !engine && "ml-auto")}
            >
              <RotateCcw className="size-4" />
            </button>
          </Tooltip>
        )}
        <button
          type="button"
          aria-label="Close assistant"
          onClick={onClose}
          className={cn(
            "grid size-8 place-items-center rounded-md text-muted hover:bg-sage-50 hover:text-pine",
            !engine && entries.length === 0 && "ml-auto",
          )}
        >
          <X className="size-4" />
        </button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 scroll-thin" aria-live="polite">
        {entries.length === 0 ? (
          <div className="pt-6">
            <p className="font-display text-[26px] leading-tight text-pine">How can I help plan your trip?</p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              I search the ATLAS catalogue, check routes and timetables, estimate budgets and suggest itinerary changes. I’ll always ask
              before changing your trip.
            </p>
            {!trip && (
              <p className="mt-3 rounded-lg bg-sage-50 p-2.5 text-[12.5px] text-ink/80">
                <Link href="/trips" className="font-semibold text-forest underline underline-offset-2">
                  Open a trip
                </Link>{" "}
                to get itinerary and budget help.
              </p>
            )}
            <div className="mt-5 flex flex-col items-start gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => submit(s)}
                  className="rounded-full border border-line-strong bg-white/70 px-3 py-1.5 text-left text-[12.5px] font-semibold text-ink/80 hover:border-forest/40 hover:text-pine"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {entries.map((e) => (
              <li key={e.id}>
                <Message entry={e} />
              </li>
            ))}
            {send.isPending && (
              <li className="flex items-center gap-2 text-[12.5px] text-muted">
                <LoaderCircle className="size-3.5 animate-spin" /> Checking the catalogue…
              </li>
            )}
          </ol>
        )}
      </div>

      <form
        className="border-t border-line p-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          submit(input);
        }}
      >
        <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-white/80 p-1.5 pl-3 focus-within:border-forest/50 focus-within:ring-2 focus-within:ring-sage/40">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Ask about places, routes or your budget…"
            aria-label="Message the assistant"
            className="max-h-32 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[13.5px] focus:outline-none"
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="primary"
            aria-label="Send"
            disabled={!input.trim() || send.isPending}
            className="rounded-xl"
          >
            <ArrowUp />
          </Button>
        </div>
        <p className="mt-1.5 flex items-center gap-1 px-1 text-[10.5px] text-faint">
          <Info className="size-3" /> Facts come from ATLAS data; prices are estimates unless marked verified.
        </p>
      </form>
    </>
  );
}

function Message({ entry }: { entry: ChatEntry }) {
  const [showTools, setShowTools] = useState(false);
  if (entry.role === "user") {
    return (
      <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-pine px-3.5 py-2 text-[13.5px] text-paper">
        {entry.content}
      </p>
    );
  }
  return (
    <div className="max-w-[95%]">
      <p className={cn("whitespace-pre-wrap text-[13.5px] leading-relaxed", entry.error ? "text-danger" : "text-ink")}>
        {entry.error ? entry.content : withEmphasis(entry.content)}
      </p>
      {entry.proposals?.map((p) => (
        <ProposalCard key={p.id} proposal={p} />
      ))}
      {entry.tools && entry.tools.length > 0 && (
        <div className="mt-1.5">
          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            aria-expanded={showTools}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-faint hover:text-pine"
          >
            <Wrench className="size-3" /> {entry.tools.length} tool call{entry.tools.length > 1 ? "s" : ""}
            <ChevronDown className={cn("size-3 transition-transform", showTools && "rotate-180")} />
          </button>
          {showTools && (
            <ul className="mt-1 space-y-0.5 border-l border-line pl-2.5">
              {entry.tools.map((t, i) => (
                <li key={i} className="text-[11.5px] text-muted">
                  {t.summary}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const PROPOSAL_EYEBROW: Record<AssistantProposal["type"], string> = {
  add_stop: "Proposed change",
  remove_stop: "Proposed removal",
  move_stop: "Proposed move",
  move_day: "Proposed day move",
  add_note: "Proposed note",
  reorder: "Proposed new order",
  set_stays: "Proposed stays",
  replace_trip: "Proposed itinerary change",
  update_preferences: "Proposed preference update",
  trip_instruction: "Proposed trip instruction",
  set_timing: "Proposed timing",
};

const APPLIED_TITLE: { [T in AssistantProposal["type"]]: (p: Extract<AssistantProposal, { type: T }>) => string } = {
  add_stop: (p) => `${p.placeName} added`,
  remove_stop: (p) => `${p.placeName} removed`,
  move_stop: (p) => `${p.placeName} moved to day ${p.toDayIndex + 1}`,
  move_day: (p) => `Day moved to position ${p.toIndex + 1}`,
  add_note: () => "Note added",
  reorder: () => "Itinerary re-ordered",
  set_stays: () => "Stays updated",
  replace_trip: () => "Itinerary updated",
  update_preferences: () => "Preferences updated",
  trip_instruction: () => "Trip instruction added",
  set_timing: (p) => `${p.placeName} retimed`,
};

function ProposalCard({ proposal }: { proposal: AssistantProposal & { status: "pending" | "applied" | "dismissed" | "stale" } }) {
  const { activeTripId } = usePreferences();
  const { data: trip } = useTrip(activeTripId);
  const edit = useTripEditor(activeTripId);
  const setStatus = useChatStore((s) => s.setProposalStatus);

  const apply = () => {
    if (!trip) return;
    const next = applyProposal(trip, proposal);
    if (!next) {
      setStatus(proposal.id, "stale");
      toast({ tone: "error", title: "Your trip changed since this suggestion", description: "Ask again for an updated proposal." });
      return;
    }
    const before = trip;
    edit(() => next);
    setStatus(proposal.id, "applied");
    toast({
      title: APPLIED_TITLE[proposal.type](proposal as never),
      action: {
        label: "Undo",
        onClick: () => {
          edit(() => ({ ...before, updatedAt: new Date().toISOString() }));
          setStatus(proposal.id, "pending");
        },
      },
    });
  };

  return (
    <div className="mt-2.5 rounded-xl border border-forest/25 bg-white/80 p-3">
      <p className="eyebrow">{PROPOSAL_EYEBROW[proposal.type]}</p>
      <p className="mt-1 whitespace-pre-wrap text-[13px] font-semibold leading-snug text-ink">{proposal.summary}</p>
      {proposal.type === "reorder" && (
        <p className="mt-1 text-[11.5px] text-muted">
          Straight-line distance {proposal.beforeKm} → {proposal.afterKm} km. Routes and budget update after applying.
        </p>
      )}
      {proposal.type === "set_stays" && (
        <p className="mt-1 text-[11.5px] text-muted">
          Travel to and from stays, counting {CHECKOUT_MINUTES} min per hotel change: {formatDuration(proposal.beforeMin)} →{" "}
          {formatDuration(proposal.afterMin)}. Routes and budget update after applying.
        </p>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        {proposal.status === "pending" ? (
          <>
            <Button size="sm" variant="primary" onClick={apply} disabled={!trip}>
              <Check /> Apply
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setStatus(proposal.id, "dismissed")}>
              Dismiss
            </Button>
          </>
        ) : (
          <span className={cn("text-[12px] font-semibold", proposal.status === "applied" ? "text-forest" : "text-faint")}>
            {proposal.status === "applied" ? "Applied" : proposal.status === "stale" ? "Out of date — ask again" : "Dismissed"}
          </span>
        )}
      </div>
    </div>
  );
}

/** Models sometimes use **bold** or *italic* despite the plain-text instruction; show emphasis, not asterisks. */
function withEmphasis(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}
