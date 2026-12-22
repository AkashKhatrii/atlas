import type { Metadata } from "next";
import { DestinationIndex } from "@/components/destinations/destination-index";
import { listCountries } from "@/features/destinations/catalog";
import { destinationRepository } from "@/features/destinations/repository";

export const metadata: Metadata = {
  title: "Destinations",
  description: "Curated destinations and attractions with verified coordinates and licensed photography.",
};

export default async function DestinationsPage() {
  const places = await destinationRepository.list({});
  const countries = listCountries();
  const live = countries.filter((c) => c.status === "live");
  const upcoming = ["FR", "IT", "AT", "DE"].flatMap((code) => countries.filter((c) => c.code === code));
  return <DestinationIndex places={places} live={live} upcoming={upcoming} />;
}
