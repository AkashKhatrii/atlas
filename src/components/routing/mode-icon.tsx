import {
  Bike,
  Bus,
  CableCar,
  Car,
  Footprints,
  PersonCycling,
  Ship,
  TrainFront,
  TrainTrack,
  TramFront,
  type LucideProps,
} from "lucide-react";
import type { TravelMode } from "@/features/itineraries/types";
import type { Vehicle } from "@/features/routing/vehicle";

const ICONS = { transit: TrainFront, driving: Car, walking: Footprints, cycling: PersonCycling } satisfies Record<TravelMode, unknown>;

const VEHICLE_ICONS = {
  train: TrainFront,
  bus: Bus,
  boat: Ship,
  "cable-car": CableCar,
  funicular: TrainTrack,
  tram: TramFront,
  car: Car,
  walk: Footprints,
  bike: Bike,
  transit: TrainFront,
} satisfies Record<Vehicle, unknown>;

export const MODE_LABELS: Record<TravelMode, string> = {
  transit: "Public transport",
  driving: "Driving",
  walking: "Walking",
  cycling: "Cycling",
};

export function ModeIcon({ mode, ...props }: { mode: TravelMode } & LucideProps) {
  const Icon = ICONS[mode];
  return <Icon aria-hidden {...props} />;
}

export function VehicleIcon({ vehicle, ...props }: { vehicle: Vehicle } & LucideProps) {
  const Icon = VEHICLE_ICONS[vehicle];
  return <Icon aria-hidden {...props} />;
}
