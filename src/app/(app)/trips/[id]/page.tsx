import type { Metadata } from "next";
import { Suspense } from "react";
import { TripPlanner } from "@/components/itinerary/trip-planner";

export const metadata: Metadata = { title: "Trip planner" };

async function Planner({ params }: { params: PageProps<"/trips/[id]">["params"] }) {
  const { id } = await params;
  return <TripPlanner tripId={id} />;
}

export default function TripPage({ params }: PageProps<"/trips/[id]">) {
  return (
    <Suspense>
      <Planner params={params} />
    </Suspense>
  );
}
