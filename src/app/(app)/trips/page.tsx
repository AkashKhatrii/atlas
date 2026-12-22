import type { Metadata } from "next";
import { TripsOverview } from "@/components/itinerary/trips-overview";

export const metadata: Metadata = { title: "My Trips" };

export default function TripsPage() {
  return <TripsOverview />;
}
