import type { Exclusion, ExperienceType, Place } from "@/types/domain";
import type { InterpretedRequest } from "./types";

const RELIGIOUS = /mosque|masjid|cathedral|church|temple|synagogue|shrine|chapel/i;

export function isReligiousPlace(place: Place): boolean {
  if (place.religious) return true;
  if (place.experienceTypes?.includes("religious")) return true;
  return RELIGIOUS.test(`${place.name} ${place.slug} ${place.summary}`);
}

export function isThemePark(place: Place): boolean {
  return Boolean(place.themePark || place.experienceTypes?.includes("theme-park"));
}

export function isClosedForTrip(place: Place, startDate: string | null): boolean {
  if (!place.closedUntil) return false;
  if (!startDate) return true;
  return startDate < place.closedUntil;
}

export function isExcluded(place: Place, request: Pick<InterpretedRequest, "exclusions" | "startDate">): boolean {
  const exclusions = request.exclusions ?? [];
  if (exclusions.includes("religious") && isReligiousPlace(place)) return true;
  if (exclusions.includes("museum") && (place.category === "museum" || place.experienceTypes?.includes("museum"))) return true;
  if (exclusions.includes("theme-park") && isThemePark(place)) return true;
  if (isClosedForTrip(place, request.startDate)) return true;
  return false;
}

export function experienceTags(place: Place): ExperienceType[] {
  if (place.experienceTypes?.length) return place.experienceTypes;
  const tags: ExperienceType[] = [];
  if (place.category === "beach") tags.push("beach");
  if (place.category === "nature" || place.category === "mountain" || place.category === "lake") tags.push("nature");
  if (place.category === "museum") tags.push("museum");
  if (place.category === "landmark" || place.category === "viewpoint" || place.category === "city") tags.push("sightseeing");
  if (isReligiousPlace(place)) tags.push("religious");
  if (isThemePark(place)) tags.push("theme-park");
  return tags;
}

export function preferenceBoost(place: Place, preferences: ExperienceType[] | undefined): number {
  if (!preferences?.length) return 0;
  const tags = experienceTags(place);
  return preferences.reduce((score, preference) => score + (tags.includes(preference) ? 14 : 0), 0);
}

export function primaryCanFillTrip(base: Place, request: InterpretedRequest): boolean {
  return (base.recommendedDuration?.maxHours ?? 0) >= request.days * 12;
}

export function wantsAbuDhabiStay(request: InterpretedRequest): boolean {
  const prefs = request.preferences ?? [];
  const interests = request.interests;
  if (request.days >= 8 && (interests.includes("museum") || prefs.includes("museum") || prefs.includes("architecture"))) return true;
  if (prefs.includes("theme-park") || request.party === "family" && prefs.includes("theme-park")) return true;
  if (interests.includes("museum") && interests.includes("landmark") && request.days >= 7) return true;
  return false;
}

export function exclusionLabel(exclusion: Exclusion): string {
  if (exclusion === "religious") return "religious attractions";
  if (exclusion === "museum") return "museums";
  return "theme parks";
}
