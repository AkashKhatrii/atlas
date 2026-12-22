import type { CurrencyCode } from "@/types/domain";

export interface CountryCostBaseline {
  /** Typical mid-range double-occupancy hotel room per night. */
  lodging: number;
  /** Typical daily meals per person. */
  food: number;
  /** Typical daily local transport per person (taxis, metro, buses). Intercity fares are priced per leg. */
  localTransport?: number;
  /** Typical daily sightseeing and entertainment spend per person (entrance tickets, tours, shows). */
  sightseeing?: number;
  currency: CurrencyCode;
  source: string;
  sourceUrl: string;
  asOf: string;
}

/**
 * Sourced country-level reference baselines used when a curated base doesn't
 * carry city-specific `costs`. Every non-Swiss entry must cite a published
 * source URL and retrieval/update date (enforced in `tests/unit/catalog.test.ts`).
 * Countries without a verified source (e.g. Mauritius, open-data countries)
 * are omitted so ATLAS leaves them unpriced rather than guessing.
 */
export const COUNTRY_COSTS: Record<string, CountryCostBaseline> = {
  CH: {
    lodging: 200,
    food: 75,
    currency: "CHF",
    source: "ATLAS Switzerland catalogue",
    sourceUrl: "https://www.myswitzerland.com",
    asOf: "2026-12-15",
  },
  AE: {
    lodging: 319,
    food: 85,
    localTransport: 16,
    sightseeing: 29,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/united-arab-emirates",
    asOf: "2026-12-21",
  },
  AT: {
    lodging: 177,
    food: 68,
    localTransport: 28,
    sightseeing: 25,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/austria",
    asOf: "2026-12-21",
  },
  CZ: {
    lodging: 126,
    food: 45,
    localTransport: 9.83,
    sightseeing: 16,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/czech-republic",
    asOf: "2026-12-21",
  },
  DE: {
    lodging: 164,
    food: 72,
    localTransport: 26,
    sightseeing: 30,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/germany",
    asOf: "2026-12-21",
  },
  ES: {
    lodging: 151,
    food: 76,
    localTransport: 32,
    sightseeing: 29,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/spain",
    asOf: "2026-12-21",
  },
  FR: {
    lodging: 332,
    food: 78,
    localTransport: 33,
    sightseeing: 34,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/france",
    asOf: "2026-12-21",
  },
  GB: {
    lodging: 200,
    food: 81,
    localTransport: 38,
    sightseeing: 35,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/united-kingdom",
    asOf: "2026-12-21",
  },
  GR: {
    lodging: 188,
    food: 89,
    localTransport: 41,
    sightseeing: 32,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/greece",
    asOf: "2026-12-21",
  },
  IT: {
    lodging: 191,
    food: 83,
    localTransport: 30,
    sightseeing: 29,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/italy",
    asOf: "2026-12-21",
  },
  LK: {
    lodging: 44,
    food: 24,
    localTransport: 4.56,
    sightseeing: 7.58,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/sri-lanka",
    asOf: "2026-12-21",
  },
  MV: {
    lodging: 235,
    food: 129,
    localTransport: 139,
    sightseeing: 37,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/maldives",
    asOf: "2026-12-21",
  },
  NL: {
    lodging: 213,
    food: 86,
    localTransport: 28,
    sightseeing: 27,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/netherlands",
    asOf: "2026-12-21",
  },
  PT: {
    lodging: 135,
    food: 73,
    localTransport: 29,
    sightseeing: 24,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/portugal",
    asOf: "2026-12-21",
  },
  SC: {
    lodging: 164,
    food: 84,
    localTransport: 67,
    sightseeing: 38,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/seychelles",
    asOf: "2026-12-21",
  },
  TH: {
    lodging: 73,
    food: 29,
    localTransport: 13,
    sightseeing: 20,
    currency: "USD",
    source: "Budget Your Trip",
    sourceUrl: "https://www.budgetyourtrip.com/thailand",
    asOf: "2026-12-21",
  },
};
