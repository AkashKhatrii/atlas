import type { RouteResult, RouteSection } from "./types";

export type Vehicle = "train" | "bus" | "boat" | "cable-car" | "funicular" | "tram" | "car" | "walk" | "bike" | "transit";

/** Swiss timetable product categories (opentransportdata.swiss). Unknown codes fall back to "transit". */
const CATEGORY_VEHICLES: Record<string, Vehicle> = {
  // Rail
  IC: "train",
  ICN: "train",
  IR: "train",
  IRE: "train",
  RE: "train",
  R: "train",
  S: "train",
  SN: "train",
  EC: "train",
  EN: "train",
  ICE: "train",
  TGV: "train",
  RJ: "train",
  RJX: "train",
  NJ: "train",
  EXT: "train",
  PE: "train",
  D: "train",
  // Road
  B: "bus",
  BUS: "bus",
  NFB: "bus",
  BN: "bus",
  EXB: "bus",
  KB: "bus",
  BP: "bus",
  // Water
  BAT: "boat",
  BAV: "boat",
  FAE: "boat",
  SHIP: "boat",
  // Mountain transport
  PB: "cable-car",
  GB: "cable-car",
  LB: "cable-car",
  SL: "cable-car",
  ASC: "cable-car",
  FUN: "funicular",
  CC: "funicular",
  // Urban
  T: "tram",
  NFT: "tram",
  TRAM: "tram",
  M: "tram",
  // Google Routes vehicle types
  RAIL: "train",
  HEAVY_RAIL: "train",
  COMMUTER_TRAIN: "train",
  HIGH_SPEED_TRAIN: "train",
  LONG_DISTANCE_TRAIN: "train",
  INTERCITY_BUS: "bus",
  TROLLEYBUS: "bus",
  SHARE_TAXI: "bus",
  FERRY: "boat",
  CABLE_CAR: "cable-car",
  GONDOLA_LIFT: "cable-car",
  AERIAL_LIFT: "cable-car",
  FUNICULAR: "funicular",
  LIGHT_RAIL: "tram",
  SUBWAY: "tram",
  METRO_RAIL: "tram",
  MONORAIL: "tram",
};

export const VEHICLE_LABELS: Record<Vehicle, string> = {
  train: "Train",
  bus: "Bus",
  boat: "Boat",
  "cable-car": "Cable car",
  funicular: "Mountain railway",
  tram: "Tram",
  car: "Car",
  walk: "On foot",
  bike: "Bike",
  transit: "Public transport",
};

/** Older cached sections only carry a label such as "IR 42". */
const categoryOf = (s: RouteSection) => (s.category ?? s.label.split(" ")[0] ?? "").toUpperCase();

const minutes = (s: RouteSection) => (s.departure && s.arrival ? (Date.parse(s.arrival) - Date.parse(s.departure)) / 60_000 : 0);

/** The vehicle that carries most of a leg, for map labels. */
export function legVehicle(route: Pick<RouteResult, "mode" | "sections">): Vehicle {
  if (route.mode === "driving") return "car";
  if (route.mode === "walking") return "walk";
  if (route.mode === "cycling") return "bike";
  const rides = (route.sections ?? []).filter((s) => s.kind === "ride");
  if (!rides.length) return "transit";
  const main = rides.reduce((a, b) => (minutes(b) > minutes(a) ? b : a));
  return CATEGORY_VEHICLES[categoryOf(main)] ?? "transit";
}
