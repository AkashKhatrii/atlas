import type { TravelMode } from "@/features/itineraries/types";
import type { RouteVerification } from "@/features/routing/types";
import type { Vehicle } from "@/features/routing/vehicle";
import type { Category, LngLat, SettlementType } from "@/types/domain";

/** Plain data the map renders. The map never reads itinerary or catalogue state directly. */
export interface MapPlace {
  slug: string;
  name: string;
  kind: "destination" | "attraction";
  category: Category;
  settlementType?: SettlementType;
  coordinates: LngLat;
  minZoom: number;
  popularity: number;
}

export interface MapTripStop {
  id: string;
  slug: string;
  name: string;
  coordinates: LngLat;
  /** 1-based order across the whole trip. */
  order: number;
  dayIndex: number;
  category: Category;
  settlementType?: SettlementType;
}

/** A place the travellers sleep, with the (1-based) nights spent there. */
export interface MapStay {
  slug: string;
  name: string;
  coordinates: LngLat;
  nights: number[];
  chosen: boolean;
}

export interface MapRoute {
  id: string;
  legKey: string;
  /** Travel to or from a night's stay, drawn more quietly than legs between stops. */
  stayLeg: boolean;
  dayIndex: number;
  mode: TravelMode;
  vehicle: Vehicle;
  durationMin: number;
  verification: RouteVerification;
  geometry: [number, number][];
  /** The stops themselves; timetable geometry runs station to station and may stop short of them. */
  from?: LngLat;
  to?: LngLat;
}

export const DAY_COLORS = ["#425C49", "#B0804A", "#4F7C8C", "#7A5C74", "#6B7F3A", "#A1583F", "#3F5F7A"];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];
