import { minZoomFor } from "@/config/categories";
import type { Place } from "@/types/domain";

/** Lightweight shape used for map markers and lists. */
export interface PlaceSummary {
  slug: string;
  name: string;
  localName?: string;
  kind: Place["kind"];
  category: Place["category"];
  settlementType?: Place["settlementType"];
  countryCode: string;
  region: string;
  coordinates: Place["coordinates"];
  parentSlug?: string;
  popularity: number;
  editorialPriority: Place["editorialPriority"];
  minZoom: number;
  thumbUrl?: string;
  summary: string;
  openData?: boolean;
  partOf?: string;
  complex?: string;
  combinedWith?: string[];
  sameAs?: string;
}

/** Open-data places (not curated by ATLAS) are addressed by their Wikidata id, e.g. "wd-q1234". */
export const OPEN_DATA_SLUG = /^wd-q[1-9][0-9]{0,11}$/;
export const isOpenDataSlug = (slug: string | null | undefined): slug is string => Boolean(slug && OPEN_DATA_SLUG.test(slug));
export const openDataSlug = (wikidataId: string) => `wd-${wikidataId.toLowerCase()}`;

export function toSummary(p: Place): PlaceSummary {
  return {
    slug: p.slug,
    name: p.name,
    localName: p.localName,
    kind: p.kind,
    category: p.category,
    settlementType: p.settlementType,
    countryCode: p.countryCode,
    region: p.region,
    coordinates: p.coordinates,
    parentSlug: p.parentSlug,
    popularity: p.popularity,
    editorialPriority: p.editorialPriority,
    minZoom: minZoomFor(p.kind, p.editorialPriority),
    thumbUrl: p.media[0]?.thumbUrl,
    summary: p.summary,
    openData: p.openData,
    ...(p.partOf ? { partOf: p.partOf } : {}),
    ...(p.complex ? { complex: p.complex } : {}),
    ...(p.combinedWith?.length ? { combinedWith: p.combinedWith } : {}),
    ...(p.sameAs ? { sameAs: p.sameAs } : {}),
  };
}

export interface PlaceDetail {
  place: Place;
  parent: PlaceSummary | null;
  children: PlaceSummary[];
  nearby: (PlaceSummary & { distanceKm: number })[];
}
