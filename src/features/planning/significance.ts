import type { Category, Place } from "@/types/domain";
import { researchBoost } from "@/features/research";
import { deservesOvernight, isMajorExcursion, signatureCategories } from "./metadata";
import { isExcluded, preferenceBoost } from "./preferences";
import type { InterpretedRequest } from "./types";

export type ExperienceRole = "destination" | "landmark" | "viewpoint" | "excursion" | "attraction";

const TRANSPORT_EXCURSION = /railway|cable|gondola|funicular|cogwheel|rack|bahn|express/i;
const VIEWED_LANDMARK = /viewpoints? (are|is) reached|seen from|views of|towering|overlook/i;

/** Geographic peaks and similar landmarks are features of a place or viewpoint, not separate visits. */
const roleCache = new WeakMap<Place, ExperienceRole>();

export function experienceRole(place: Place): ExperienceRole {
  if (place.experienceRole) return place.experienceRole;
  if (place.kind === "destination") return "destination";
  let role = roleCache.get(place);
  if (!role) {
    role = inferRole(place);
    roleCache.set(place, role);
  }
  return role;
}

function inferRole(place: Place): ExperienceRole {
  const access = `${place.gettingThere?.join(" ") ?? ""} ${place.summary ?? ""} ${place.highlights?.join(" ") ?? ""}`;
  if (place.category === "mountain" && place.parentSlug && VIEWED_LANDMARK.test(access) && !TRANSPORT_EXCURSION.test(place.summary)) {
    return "landmark";
  }
  if (place.category === "viewpoint" || TRANSPORT_EXCURSION.test(access) || place.accessMode === "cable") {
    return isMajorExcursion(place) || place.category === "viewpoint" ? "excursion" : "viewpoint";
  }
  return "attraction";
}

export function isGeographicLandmark(place: Place): boolean {
  return experienceRole(place) === "landmark";
}

/**
 * Baseline importance used when interests are empty or when an iconic place
 * sits outside the selected interests. Popularity alone does not decide this.
 */
export function destinationSignificance(place: Place): number {
  const priority = place.editorialPriority === 1 ? 34 : place.editorialPriority === 2 ? 18 : 8;
  const popularity = Math.round(place.popularity / 5);
  const destination = place.kind === "destination" ? 10 : 0;
  const overnight = deservesOvernight(place) ? 8 : 0;
  const unique = place.editorialPriority === 1 && place.kind === "attraction" && !isGeographicLandmark(place) ? 8 : 0;
  const access = place.transitStop || place.accessMode ? 4 : 0;
  const landmark = isGeographicLandmark(place) ? -12 : 0;
  return priority + popularity + destination + overnight + unique + access + landmark;
}

function signatureMatch(place: Place, request: InterpretedRequest): boolean {
  return request.countries.some((code) => signatureCategories(code).includes(place.category));
}

export function preferenceScore(place: Place, request: InterpretedRequest): number {
  if (isExcluded(place, request)) return -1000;
  const research = researchBoost(place.slug, request.countries, request.firstVisit);
  const prefs = preferenceBoost(place, request.preferences);
  if (request.interests.length === 0) {
    const signature = signatureMatch(place, request) ? 10 : -4;
    const museum = place.category === "museum" && !signatureMatch(place, request) ? -10 : 0;
    return destinationSignificance(place) / 4 + signature + museum + research + prefs;
  }
  if (request.interests.includes(place.category)) return 32 + research + prefs;
  if (destinationSignificance(place) >= 55 || place.editorialPriority === 1) return 8 + research + prefs;
  if (place.category === "museum") return -22 + research + prefs;
  return -14 + research + prefs;
}

export function categoryLimit(category: Category, request: InterpretedRequest): number {
  if (request.interests.includes(category)) return 3;
  if (request.interests.length === 0 && (category === "landmark" || category === "viewpoint" || category === "beach")) return 2;
  return 1;
}

export function museumTripLimit(request: InterpretedRequest): number {
  if (request.interests.includes("museum")) return Number.POSITIVE_INFINITY;
  const signature = request.countries.some((code) => signatureCategories(code).includes("museum"));
  if (request.interests.length === 0 && signature) return Math.max(2, Math.ceil(request.days / 2));
  return 1;
}

export function overlapsExperience(place: Place, chosen: Place[]): boolean {
  if (!isGeographicLandmark(place)) return false;
  return chosen.some(
    (other) =>
      other.slug === place.parentSlug ||
      other.parentSlug === place.parentSlug ||
      other.slug === place.slug,
  );
}

export function experienceAnchor(place: Place, base: Place): string {
  if (place.kind === "destination") return place.slug;
  return place.cluster ?? place.parentSlug ?? base.slug;
}
