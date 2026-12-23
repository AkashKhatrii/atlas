import type { ProviderRoute, RouteSection } from "@/features/routing/types";
import { stationAccessMin, type TransportPlace } from "./estimate";
import type { Journey, JourneyBasis, JourneySegment, TransportMode } from "./types";

/** Timetable product categories (opentransportdata.swiss) and Google transit vehicle types. */
const CATEGORY_MODE: [RegExp, TransportMode][] = [
  [/^(ICE|TGV|FR|FA|ITA|AVE|RJX?|EST|HIGH_SPEED_TRAIN)$/i, "high-speed-rail"],
  [/^(IC|ICN|IR|EC|EN|NJ|RE|R|S|SN|PE|TER|RB|HEAVY_RAIL|RAIL|COMMUTER_TRAIN|LONG_DISTANCE_TRAIN|MONORAIL)$/i, "regional-rail"],
  [/^(PB|GB|SL|CC|FUN|ZB|CABLE_CAR|GONDOLA_LIFT|FUNICULAR|AERIAL_TRAM)$/i, "cable"],
  [/^(BAT|FAE|BOAT|FERRY)$/i, "ferry"],
  [/^(B|BUS|EXB|NFB|KB|TROLLEYBUS|INTERCITY_BUS|SHARE_TAXI)$/i, "bus"],
  [/^(T|TRAM|M|SUBWAY|METRO_RAIL|NFT)$/i, "local-transit"],
];

export function sectionMode(section: RouteSection): TransportMode {
  if (section.kind === "walk") return "walk";
  const category = section.category?.trim() ?? "";
  for (const [pattern, mode] of CATEGORY_MODE) if (pattern.test(category)) return mode;
  return "regional-rail";
}

const minutesBetween = (a?: string, b?: string) => {
  if (!a || !b) return 0;
  const ms = Date.parse(b) - Date.parse(a);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60_000) : 0;
};

/**
 * Normalises a provider route into a door-to-door journey.
 * Station-to-station timetables (`stationToStation`) get station access added at each end once;
 * door-to-door providers (Google) already include it and get nothing added.
 */
export function journeyFromRoute(
  route: ProviderRoute,
  ends: { from?: TransportPlace; to?: TransportPlace; stationToStation: boolean; retrievedAt: string },
): Journey {
  if (route.journey) return route.journey;
  const rides = (route.sections ?? []).filter((s) => s.kind === "ride");
  const segments: JourneySegment[] = [];
  const access = (place: TransportPlace | undefined) => (ends.stationToStation && place?.kind === "destination" ? stationAccessMin(place) : 0);
  const accessFrom = access(ends.from);
  const accessTo = access(ends.to);
  if (accessFrom) segments.push({ kind: "access", mode: "local-transit", minutes: accessFrom, label: "To the station" });

  let primary: TransportMode;
  if (route.mode === "driving") primary = "drive";
  else if (route.mode === "walking") primary = "walk";
  else if (route.mode === "cycling") primary = "cycle";
  else primary = "local-transit";

  let onboard = 0;
  if (rides.length) {
    const byMode = new Map<TransportMode, number>();
    for (const ride of rides) {
      const minutes = minutesBetween(ride.departure, ride.arrival);
      const mode = sectionMode(ride);
      byMode.set(mode, (byMode.get(mode) ?? 0) + minutes);
      onboard += minutes;
      segments.push({ kind: "onboard", mode, minutes, label: [ride.label, `${ride.from} → ${ride.to}`].filter(Boolean).join(" · ") });
    }
    primary = [...byMode.entries()].sort((a, b) => b[1] - a[1])[0][0];
    if (byMode.has("cable") && byMode.size > 1) primary = "mixed";
  }
  if (!rides.length || onboard === 0) {
    onboard = route.durationMin;
    segments.push({ kind: "onboard", mode: primary, minutes: route.durationMin, label: route.provider.name });
  } else if (route.durationMin > onboard) {
    const rest = route.durationMin - onboard;
    segments.push({ kind: (route.transfers ?? 0) > 0 ? "transfer" : "wait", mode: primary, minutes: rest, label: (route.transfers ?? 0) > 0 ? "Changes and walks between services" : "Walking and waiting" });
  }
  if (accessTo) segments.push({ kind: "egress", mode: "local-transit", minutes: accessTo, label: "From the station" });

  const sum = (kinds: JourneySegment["kind"][]) => segments.filter((s) => kinds.includes(s.kind)).reduce((a, s) => a + s.minutes, 0);
  const scheduled = route.verification === "live" && route.mode === "transit" && rides.some((r) => r.departure);
  const basis: JourneyBasis = route.verification === "live" ? (scheduled ? "scheduled" : "estimated") : "demo";
  const onboardMin = sum(["onboard"]);
  const accessMin = sum(["access", "egress"]);
  const transferMin = sum(["transfer"]);
  const bufferMin = sum(["wait"]);
  return {
    mode: primary,
    onboardMin,
    accessMin,
    transferMin,
    bufferMin,
    totalMin: onboardMin + accessMin + transferMin + bufferMin,
    transfers: route.transfers ?? Math.max(0, rides.length - 1),
    distanceKm: route.distanceKm,
    segments,
    basis,
    provider: route.provider.name,
    retrievedAt: route.verification === "live" ? ends.retrievedAt : undefined,
    departure: route.departure,
    arrival: route.arrival,
    confidence: basis === "scheduled" ? (route.scheduleBasis === "reference-date" ? "medium" : "high") : basis === "estimated" ? "medium" : "low",
    notes: [],
  };
}
