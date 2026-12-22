import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintTrip } from "@/components/itinerary/print-trip";

export const metadata: Metadata = { title: "Print itinerary", robots: { index: false } };

async function Print({ params }: { params: PageProps<"/print/[id]">["params"] }) {
  const { id } = await params;
  return <PrintTrip tripId={id} />;
}

export default function PrintPage({ params }: PageProps<"/print/[id]">) {
  return (
    <Suspense>
      <Print params={params} />
    </Suspense>
  );
}
