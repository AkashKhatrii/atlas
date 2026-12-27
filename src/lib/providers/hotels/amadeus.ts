import "server-only";
import { serverEnv } from "@/config/server-env";
import { isCurrency, pickTierRate, type HotelNightQuote } from "@/features/budget/quotes";
import type { BudgetTier } from "@/features/itineraries/types";
import type { TaxStatus } from "@/features/budget/expenses";

const RATINGS: Record<BudgetTier, string> = {
  budget: "1,2,3",
  comfortable: "3,4",
  premium: "4,5",
};

interface Token {
  value: string;
  expires: number;
}

let token: Token | null = null;

export function amadeusConfigured() {
  return Boolean(serverEnv.amadeusClientId && serverEnv.amadeusClientSecret);
}

async function accessToken(signal: AbortSignal): Promise<string> {
  if (token && token.expires > Date.now() + 30_000) return token.value;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: serverEnv.amadeusClientId,
    client_secret: serverEnv.amadeusClientSecret,
  });
  const res = await fetch(`${serverEnv.amadeusBaseUrl}/v1/security/oauth2/token`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error(`Amadeus auth failed (${res.status})`);
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new Error("Amadeus auth returned no token");
  token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 1700) * 1000 };
  return token.value;
}

async function amadeusGet(path: string, signal: AbortSignal): Promise<unknown> {
  const bearer = await accessToken(signal);
  const res = await fetch(`${serverEnv.amadeusBaseUrl}${path}`, {
    signal,
    headers: { Authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) throw new Error(`Amadeus request failed (${res.status})`);
  return res.json();
}

function taxStatus(taxes: { included?: boolean }[] | undefined): TaxStatus {
  if (!taxes?.length) return "unknown";
  if (taxes.every((tax) => tax.included === true)) return "included";
  if (taxes.some((tax) => tax.included === false)) return "excluded";
  return "unknown";
}

export async function quoteAmadeusStay(args: {
  lat: number;
  lng: number;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  tier: BudgetTier;
  signal: AbortSignal;
}): Promise<Omit<HotelNightQuote, "dayIndex"> | null> {
  if (!amadeusConfigured()) return null;
  const listPath = `/v1/reference-data/locations/hotels/by-geocode?latitude=${args.lat}&longitude=${args.lng}&radius=15&radiusUnit=KM&ratings=${RATINGS[args.tier]}`;
  let listed = (await amadeusGet(listPath, args.signal)) as { data?: { hotelId?: string }[] };
  let ids = (listed.data ?? []).map((hotel) => hotel.hotelId).filter((id): id is string => Boolean(id)).slice(0, 20);
  if (!ids.length) {
    listed = (await amadeusGet(`/v1/reference-data/locations/hotels/by-geocode?latitude=${args.lat}&longitude=${args.lng}&radius=15&radiusUnit=KM`, args.signal)) as {
      data?: { hotelId?: string }[];
    };
    ids = (listed.data ?? []).map((hotel) => hotel.hotelId).filter((id): id is string => Boolean(id)).slice(0, 20);
  }
  if (!ids.length) return null;

  const rates: { nightly: number; currency: string; tax: TaxStatus; name?: string }[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = ids.slice(i, i + 10);
    const query = new URLSearchParams({
      hotelIds: batch.join(","),
      adults: String(args.adults),
      checkInDate: args.checkIn,
      checkOutDate: args.checkOut,
      roomQuantity: "1",
      bestRateOnly: "true",
    });
    const offers = (await amadeusGet(`/v3/shopping/hotel-offers?${query}`, args.signal)) as {
      data?: {
        available?: boolean;
        hotel?: { name?: string };
        offers?: { price?: { currency?: string; total?: string; taxes?: { included?: boolean }[] } }[];
      }[];
    };
    for (const hotel of offers.data ?? []) {
      if (hotel.available === false) continue;
      const offer = hotel.offers?.[0];
      const total = Number(offer?.price?.total);
      const currency = offer?.price?.currency;
      if (!offer || !currency || !Number.isFinite(total) || total <= 0 || args.nights < 1) continue;
      rates.push({ nightly: total / args.nights, currency, tax: taxStatus(offer.price?.taxes), name: hotel.hotel?.name });
    }
  }

  const currency = rates.find((rate) => isCurrency(rate.currency))?.currency;
  if (!currency || !isCurrency(currency)) return null;
  const same = rates.filter((rate) => rate.currency === currency);
  const nightly = pickTierRate(
    same.map((rate) => rate.nightly),
    args.tier,
  );
  if (nightly === null) return null;
  const chosen = same.find((rate) => rate.nightly === nightly) ?? same[0];
  return {
    nightly: Math.round(nightly * 100) / 100,
    currency,
    tax: chosen?.tax ?? "unknown",
    reliability: "verified-live",
    retrievedAt: new Date().toISOString(),
    hotelName: chosen?.name,
    sampleSize: same.length,
    sourceUrl: "https://developers.amadeus.com/",
  };
}
