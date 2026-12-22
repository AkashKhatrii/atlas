import { listCountries, listPlaces } from "@/features/destinations/catalog";

export async function GET() {
  const counts = new Map<string, number>();
  for (const p of listPlaces()) counts.set(p.countryCode, (counts.get(p.countryCode) ?? 0) + 1);
  return Response.json({
    countries: listCountries().map((c) => ({ ...c, placeCount: counts.get(c.code) ?? 0 })),
  });
}
