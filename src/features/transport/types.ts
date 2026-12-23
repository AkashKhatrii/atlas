/**
 * Transport modes ATLAS reasons about. A trip's travel preference (`TravelMode`) is what the traveller
 * chose; a `TransportMode` is what a journey actually uses.
 */
export const TRANSPORT_MODES = [
  "high-speed-rail",
  "regional-rail",
  "local-transit",
  "bus",
  "ferry",
  "cable",
  "walk",
  "cycle",
  "drive",
  "flight",
  "mixed",
] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

/**
 * Where a journey's times come from:
 * - `scheduled`: a real timetable connection (for the trip date or a labelled reference date);
 * - `estimated`: ATLAS's transport model or a provider route without a timetable;
 * - `demo`: schematic geometry only, for places ATLAS has no metadata for.
 */
export type JourneyBasis = "scheduled" | "estimated" | "demo";

export type SegmentKind = "access" | "wait" | "onboard" | "transfer" | "egress";

export interface JourneySegment {
  kind: SegmentKind;
  mode: TransportMode;
  minutes: number;
  label: string;
  distanceKm?: number;
}

/**
 * One door-to-door journey. `totalMin` is always the sum of the four parts, so the onboard time can be shown
 * separately without counting access or transfers twice.
 */
export interface Journey {
  mode: TransportMode;
  /** Minutes on the train, bus, boat or in the car. */
  onboardMin: number;
  /** Getting from the origin to the station or stop, and from the arrival stop to the destination. */
  accessMin: number;
  /** Changing between services. */
  transferMin: number;
  /** Boarding, security and waiting for the first departure. */
  bufferMin: number;
  totalMin: number;
  transfers: number;
  distanceKm: number;
  segments: JourneySegment[];
  basis: JourneyBasis;
  provider: string;
  /** ISO timestamp the provider answered; absent for model estimates. */
  retrievedAt?: string;
  departure?: string;
  arrival?: string;
  confidence: "high" | "medium" | "low";
  notes: string[];
}

export const TRANSPORT_MODE_LABEL: Record<TransportMode, string> = {
  "high-speed-rail": "High-speed train",
  "regional-rail": "Regional train",
  "local-transit": "Local public transport",
  bus: "Bus",
  ferry: "Ferry / water bus",
  cable: "Cable car / mountain railway",
  walk: "Walk",
  cycle: "Bike",
  drive: "Car / taxi",
  flight: "Flight or long-distance connection",
  mixed: "Mixed modes",
};

export const JOURNEY_BASIS_LABEL: Record<JourneyBasis, string> = {
  scheduled: "Timetable",
  estimated: "Estimate",
  demo: "Schematic",
};
