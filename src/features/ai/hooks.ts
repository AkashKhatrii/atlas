"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  addDay,
  addStop,
  applyOrder,
  applyStays,
  findStop,
  moveDay,
  moveStop,
  removeStop,
  setStopTiming,
  tripSlugs,
  updateDayInstructions,
  updateDayNote,
  updateStopInstructions,
  updateStopNote,
  updateTripInstructions,
  updateTripPreferences,
} from "@/features/itineraries/operations";
import type { Trip } from "@/features/itineraries/types";
import { uid } from "@/lib/utils";
import type { CurrencyCode } from "@/types/domain";
import type { AssistantProposal, AssistantReply, ChatMessage, ToolTrace } from "./types";

export type ProposalStatus = "pending" | "applied" | "dismissed" | "stale";

export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools?: ToolTrace[];
  proposals?: (AssistantProposal & { status: ProposalStatus })[];
  error?: boolean;
}

interface ChatState {
  entries: ChatEntry[];
  push: (e: ChatEntry) => void;
  setProposalStatus: (proposalId: string, status: ProposalStatus) => void;
  clear: () => void;
}

/** Conversation survives navigation within the session; it isn't persisted. */
export const useChatStore = create<ChatState>()((set) => ({
  entries: [],
  push: (e) => set((s) => ({ entries: [...s.entries, e] })),
  setProposalStatus: (proposalId, status) =>
    set((s) => ({
      entries: s.entries.map((e) =>
        e.proposals?.some((p) => p.id === proposalId)
          ? { ...e, proposals: e.proposals.map((p) => (p.id === proposalId ? { ...p, status } : p)) }
          : e,
      ),
    })),
  clear: () => set({ entries: [] }),
}));

export function useAssistantEngine(enabled: boolean) {
  return useQuery({
    queryKey: ["assistant-engine"],
    queryFn: async () => {
      const res = await fetch("/api/ai/chat");
      if (!res.ok) throw new Error("Assistant unavailable");
      return ((await res.json()) as { engine: AssistantReply["engine"] }).engine;
    },
    enabled,
    staleTime: Infinity,
  });
}

export function useSendMessage() {
  const { push } = useChatStore();
  return useMutation({
    mutationFn: async ({ history, trip, currency }: { history: ChatMessage[]; trip: Trip | null; currency: CurrencyCode }) => {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-20), trip, currency }),
      });
      const body = (await res.json().catch(() => ({}))) as AssistantReply & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `The assistant failed (${res.status}).`);
      return body;
    },
    onSuccess: (reply) =>
      push({
        id: uid(),
        role: "assistant",
        content: reply.message,
        tools: reply.tools,
        proposals: reply.proposals.map((p) => ({ ...p, status: "pending" as const })),
      }),
    onError: (error) => push({ id: uid(), role: "assistant", content: (error as Error).message, error: true }),
  });
}

/**
 * Applies a confirmed proposal. Returns null when the trip has changed so the
 * proposal no longer fits (e.g. stops were added or removed since).
 */
export function applyProposal(trip: Trip, proposal: AssistantProposal): Trip | null {
  if (proposal.type === "add_stop") {
    if (proposal.dayIndex === null) {
      const withDay = addDay(trip);
      return addStop(withDay, proposal.placeSlug, withDay.days.at(-1)!.id, undefined, { userAdded: true });
    }
    const day = trip.days[proposal.dayIndex];
    // Accepted suggestions count as the traveller's own picks, so regeneration keeps them.
    return day ? addStop(trip, proposal.placeSlug, day.id, proposal.index, { userAdded: true }) : null;
  }
  if (proposal.type === "remove_stop") {
    return stopIs(trip, proposal.stopId, proposal.placeSlug) ? removeStop(trip, proposal.stopId) : null;
  }
  if (proposal.type === "move_stop") {
    const dayExists = trip.days.some((d) => d.id === proposal.toDayId);
    return dayExists && stopIs(trip, proposal.stopId, proposal.placeSlug)
      ? moveStop(trip, proposal.stopId, proposal.toDayId, proposal.toIndex)
      : null;
  }
  if (proposal.type === "move_day") {
    return trip.days.some((d) => d.id === proposal.dayId) && proposal.toIndex < trip.days.length
      ? moveDay(trip, proposal.dayId, proposal.toIndex)
      : null;
  }
  if (proposal.type === "add_note") {
    const day = trip.days.find((d) => d.id === proposal.dayId);
    if (!day) return null;
    if (proposal.kind === "instructions") {
      if (proposal.stopId === null) return updateDayInstructions(trip, day.id, appendNote(day.instructions, proposal.note));
      const stop = day.stops.find((s) => s.id === proposal.stopId);
      return stop ? updateStopInstructions(trip, stop.id, appendNote(stop.instructions, proposal.note)) : null;
    }
    if (proposal.stopId === null) return updateDayNote(trip, day.id, appendNote(day.note, proposal.note));
    const stop = day.stops.find((s) => s.id === proposal.stopId);
    return stop ? updateStopNote(trip, stop.id, appendNote(stop.note, proposal.note)) : null;
  }
  if (proposal.type === "replace_trip") {
    return { ...proposal.trip, id: trip.id, createdAt: trip.createdAt, updatedAt: new Date().toISOString() };
  }
  if (proposal.type === "update_preferences") {
    return updateTripPreferences(trip, proposal.preferences);
  }
  if (proposal.type === "trip_instruction") {
    return updateTripInstructions(trip, appendNote(trip.instructions, proposal.instruction));
  }
  if (proposal.type === "set_timing") {
    return stopIs(trip, proposal.stopId, proposal.placeSlug)
      ? setStopTiming(trip, proposal.stopId, { startTime: proposal.startTime, durationMin: proposal.durationMin })
      : null;
  }
  if (proposal.type === "set_stays") {
    return proposal.slugsByDay.length === trip.days.length ? applyStays(trip, proposal.slugsByDay) : null;
  }
  const current = [...tripSlugs(trip)].sort().join(",");
  const proposed = proposal.slugsByDay.flat().sort().join(",");
  const sameShape = proposal.slugsByDay.length === trip.days.length;
  return current === proposed && sameShape ? applyOrder(trip, proposal.slugsByDay) : null;
}

function stopIs(trip: Trip, stopId: string, placeSlug: string) {
  const at = findStop(trip, stopId);
  return at !== null && trip.days[at.dayIndex].stops[at.index].placeSlug === placeSlug;
}

function appendNote(existing: string | undefined, note: string) {
  if (existing?.includes(note)) return existing;
  return existing?.trim() ? `${existing.trim()}\n${note}` : note;
}
