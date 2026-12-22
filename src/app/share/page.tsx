import type { Metadata } from "next";
import { SharedTripView } from "@/components/share/shared-trip-view";

export const metadata: Metadata = { title: "Shared trip", robots: { index: false } };

export default function SharePage() {
  return <SharedTripView />;
}
