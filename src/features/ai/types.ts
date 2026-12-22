import type { Trip } from "@/features/itineraries/types";
import type { CurrencyCode } from "@/types/domain";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Changes the assistant wants to make. They are never applied on the server;
 * the user confirms each one in the UI.
 */
export type AssistantProposal =
  | {
      id: string;
      type: "add_stop";
      placeSlug: string;
      placeName: string;
      /** 0-based day index, or null to append a new day. */
      dayIndex: number | null;
      /** 0-based position within the day; omitted to append. */
      index?: number;
      summary: string;
    }
  | { id: string; type: "remove_stop"; stopId: string; placeSlug: string; placeName: string; dayIndex: number; summary: string }
  | {
      id: string;
      type: "move_stop";
      stopId: string;
      placeSlug: string;
      placeName: string;
      toDayId: string;
      toDayIndex: number;
      toIndex: number;
      summary: string;
    }
  | { id: string; type: "move_day"; dayId: string; toIndex: number; summary: string }
  | { id: string; type: "add_note"; dayId: string; stopId: string | null; note: string; summary: string; kind?: "personal" | "ai" | "instructions" }
  | { id: string; type: "replace_trip"; trip: Trip; summary: string }
  | { id: string; type: "update_preferences"; preferences: NonNullable<Trip["preferences"]>; summary: string }
  /** Appends a trip-wide traveller instruction the schedule and assistant follow. */
  | { id: string; type: "trip_instruction"; instruction: string; summary: string }
  /** Sets (or clears with null) a stop's start time and visit length. */
  | {
      id: string;
      type: "set_timing";
      stopId: string;
      placeSlug: string;
      placeName: string;
      startTime?: string | null;
      durationMin?: number | null;
      summary: string;
    }
  | {
      id: string;
      type: "reorder";
      slugsByDay: string[][];
      summary: string;
      beforeKm: number;
      afterKm: number;
    }
  | {
      id: string;
      type: "set_stays";
      /** Stay per day index (the night after that day); null leaves the night unchanged. */
      slugsByDay: (string | null)[];
      summary: string;
      /** Travel minutes including check-out time, before and after. */
      beforeMin: number;
      afterMin: number;
    };

export interface ToolTrace {
  name: string;
  summary: string;
}

export interface AssistantReply {
  message: string;
  proposals: AssistantProposal[];
  tools: ToolTrace[];
  engine: "anthropic" | "openai" | "deepseek" | "offline";
}

export interface AssistantRequest {
  messages: ChatMessage[];
  trip: Trip | null;
  currency: CurrencyCode;
}
