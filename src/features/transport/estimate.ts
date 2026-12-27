import { RAIL_EDGES, RAIL_HUBS, RAIL_LINE_CLASSES, type RailHub } from "@/data/transport/rail-network";
import type { TravelMode } from "@/features/itineraries/types";
import { isAlpine, needsWaterTransfer } from "@/features/planning/metadata";
import { haversineKm } from "@/lib/geo";
import type { Place } from "@/types/domain";
import { airportFor } from "./airports";
import type { Journey, JourneySegment, TransportMode } from "./types";

/**
 * ATLAS's transport model: mode-aware door-to-door estimates for when no live timetable answers.
 * Every result is labelled `basis: "estimated"` and never presented as a schedule.
 *
 * - Intercity rail follows the hub network in `rail-network.ts` (high-speed and main lines by line class).
 * - Other public-transport hops use country-calibrated regional speeds, labelled rail or bus by country.
 * - Lagoon and island hops use water-bus or ferry speeds; road-only places use a road transfer.
 * A rail journey never falls back to road speeds.
 */

export type TransportPlace = Pick<Place, "slug" | "name" | "kind" | "category" | "countryCode" | "region" | "coordinates"> &
  Partial<Pick<Place, "parentSlug" | "settlementType" | "accessMode" | "gettingThere" | "facts" | "summary" | "transitStop">>;

const PROFILE: Record<TravelMode, { detour: number; localKmh: number; overheadMin: number }> = {
  driving: { detour: 1.35, localKmh: 38, overheadMin: 8 },
  transit: { detour: 1.3, localKmh: 32, overheadMin: 12 },
  cycling: { detour: 1.25, localKmh: 15, overheadMin: 4 },
  walking: { detour: 1.2, localKmh: 4.5, overheadMin: 0 },
};

/** Straight-line km covered at city speed before a hop reaches the intercity network or highway. */
const URBAN_KM = 5;
/**
 * Straight-line km/h between towns on regional services, calibrated against typical timetables:
 * dense rail networks are fast, bus-led and hilly networks are slow.
 */
const TRANSIT_KMH: Record<string, number> = {
  CH: 65, AT: 70, NL: 75, BE: 75, DE: 75, FR: 75, IT: 75, ES: 75, GB: 75, PT: 65, CZ: 65,
  AE: 75, GR: 45, TH: 45, VN: 45, LK: 30, MU: 35, SC: 30, MV: 30,
};
const DEFAULT_TRANSIT_KMH = 55;
const DRIVING_KMH: Record<string, number> = { CH: 55, AT: 60, LK: 30, TH: 55, VN: 50, GR: 50, MU: 40, SC: 30, MV: 30 };
const DEFAULT_DRIVING_KMH = 70;
/** Countries whose regional public transport between towns is mainly rail; elsewhere it is mainly bus. */
const RAIL_COUNTRIES = new Set(["CH", "AT", "NL", "BE", "DE", "FR", "IT", "ES", "GB", "PT", "CZ"]);
const CLIMB_THRESHOLD_M = 400;
const CLIMB_MIN_PER_KM = 40;
/** Below this straight-line distance a hop stays within one town's local network. */
const LOCAL_KM = 12;
/** Network journeys only beat regional services over longer distances. */
const NETWORK_MIN_KM = 40;
const HSR_BOARDING_MIN = 10;
const RAIL_DWELL_MIN = 3;
const RAIL_TRANSFER_MIN = 15;
const BORDER_RAIL_BUFFER_MIN = 30;
const WATER_BUS_KMH = 16;
/** Public-transport requests shorter than this are walked (matches the routing service). */
export const WALK_HOP_KM = 1.2;

const ROAD_ACCESS = /\b(taxi|car|by road|drive|driving|tour|tours|pick-?up|jeep|4x4|ride-hail|tuk-tuk|scooter|private transfer)\b/i;
const PUBLIC_ACCESS = /\b(metro|train|tram|bus|rail|railway|ferry|boat|abra|funicular|cable car|gondola|bts|mrt|station)\b/i;
const WATER_ACCESS = /\b(vaporetto|water ?bus|water taxi|ferry|ferries|boat|abra|speedboat|seaplane|traghetto)\b/i;
const LAND_TRANSIT = /\b(train|trains|rail|railway|metro|tram|station|funicular)\b/i;

const roadCache = new WeakMap<object, boolean>();
const waterCache = new WeakMap<object, boolean>();

/** Reached by road only, from the access mode or the catalogue's own getting-there notes. */
export function roadOnly(place: TransportPlace): boolean {
  if (place.accessMode) return place.accessMode === "road";
  if (place.kind !== "attraction") return false;
  let road = roadCache.get(place);
  if (road === undefined) {
    const text = place.gettingThere?.join(" ") ?? "";
    road = ROAD_ACCESS.test(text) && !PUBLIC_ACCESS.test(text);
    roadCache.set(place, road);
  }
  return road;
}

/** Reached by boat (lagoon islands, harbour crossings), with no land public transport recorded. */
export function waterAccess(place: TransportPlace): boolean {
  if (place.accessMode) return place.accessMode === "boat";
  let water = waterCache.get(place);
  if (water === undefined) {
    const text = place.gettingThere?.join(" ") ?? "";
    water = WATER_ACCESS.test(text) && !LAND_TRANSIT.test(text);
    waterCache.set(place, water);
  }
  return water;
}

function elevationGainM(from: TransportPlace, to: TransportPlace): number {
  const a = from.facts?.elevationM;
  const b = to.facts?.elevationM;
  return a === undefined || b === undefined ? 0 : Math.abs(a - b);
}

/** In-vehicle minutes: city speed for the first stretch, then the country's regional speed. */
function movingMinutes(straightKm: number, mode: TravelMode, from: TransportPlace, to: TransportPlace): number {
  const profile = PROFILE[mode];
  const urbanKmh = profile.localKmh / profile.detour;
  if (mode === "walking" || mode === "cycling") return (straightKm / urbanKmh) * 60;
  const urban = Math.min(straightKm, URBAN_KM);
  const rest = straightKm - urban;
  const speedIn = (code: string) =>
    mode === "transit" ? (TRANSIT_KMH[code] ?? DEFAULT_TRANSIT_KMH) : (DRIVING_KMH[code] ?? DEFAULT_DRIVING_KMH);
  const interKmh = (speedIn(from.countryCode) + speedIn(to.countryCode)) / 2;
  return (urban / urbanKmh) * 60 + (rest / interKmh) * 60;
}

// ─── Journey assembly ──────────────────────────────────────────────────────

const round = (n: number) => Math.max(0, Math.round(n));

function assemble(
  mode: TransportMode,
  segments: JourneySegment[],
  extra: { distanceKm: number; transfers: number; confidence: Journey["confidence"]; notes: string[] },
): Journey {
  const parts = segments.filter((s) => s.minutes > 0).map((s) => ({ ...s, minutes: round(s.minutes) }));
  const sum = (kinds: JourneySegment["kind"][]) => parts.filter((s) => kinds.includes(s.kind)).reduce((a, s) => a + s.minutes, 0);
  const onboardMin = sum(["onboard"]);
  const accessMin = sum(["access", "egress"]);
  const transferMin = sum(["transfer"]);
  const bufferMin = sum(["wait"]);
  return {
    mode,
    onboardMin,
    accessMin,
    transferMin,
    bufferMin,
    totalMin: onboardMin + accessMin + transferMin + bufferMin,
    transfers: extra.transfers,
    distanceKm: Math.round(extra.distanceKm * 10) / 10,
    segments: parts,
    basis: "estimated",
    provider: "atlas-transport-model",
    confidence: extra.confidence,
    notes: extra.notes,
  };
}

// ─── Rail network ──────────────────────────────────────────────────────────

const HUB_BY_ID = new Map(RAIL_HUBS.map((h) => [h.id, h]));
const hubKm = (a: RailHub, b: RailHub) => haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
const ADJACENCY = (() => {
  const adj = new Map<string, { to: string; minutes: number; km: number; highSpeed: boolean }[]>();
  for (const [a, b, line] of RAIL_EDGES) {
    const ha = HUB_BY_ID.get(a);
    const hb = HUB_BY_ID.get(b);
    if (!ha || !hb) continue;
    const km = hubKm(ha, hb);
    const minutes = (km / RAIL_LINE_CLASSES[line]) * 60;
    const highSpeed = line === "hsr" || line === "hsr-300";
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!adj.has(x)) adj.set(x, []);
      adj.get(x)!.push({ to: y, minutes, km, highSpeed });
    }
  }
  return adj;
})();
const NETWORK_COUNTRIES = new Set(RAIL_HUBS.map((h) => h.countryCode));

interface RailPath {
  minutes: number;
  km: number;
  hops: number;
  highSpeedKm: number;
  crossBorder: boolean;
}

const pathCache = new Map<string, RailPath | null>();

/** Fastest path between two hubs (Dijkstra over a small graph), with a dwell at each intermediate hub. */
export function railPath(fromHub: string, toHub: string): RailPath | null {
  const key = `${fromHub}>${toHub}`;
  if (pathCache.has(key)) return pathCache.get(key)!;
  const dist = new Map<string, RailPath>([[fromHub, { minutes: 0, km: 0, hops: 0, highSpeedKm: 0, crossBorder: false }]]);
  const done = new Set<string>();
  for (;;) {
    let current: string | null = null;
    for (const [id, path] of dist) if (!done.has(id) && (current === null || path.minutes < dist.get(current)!.minutes)) current = id;
    if (current === null || current === toHub) break;
    done.add(current);
    const here = dist.get(current)!;
    for (const edge of ADJACENCY.get(current) ?? []) {
      const minutes = here.minutes + edge.minutes + (here.hops > 0 ? RAIL_DWELL_MIN : 0);
      const prev = dist.get(edge.to);
      if (!prev || minutes < prev.minutes) {
        dist.set(edge.to, {
          minutes,
          km: here.km + edge.km,
          hops: here.hops + 1,
          highSpeedKm: here.highSpeedKm + (edge.highSpeed ? edge.km : 0),
          crossBorder: here.crossBorder || HUB_BY_ID.get(current)!.countryCode !== HUB_BY_ID.get(edge.to)!.countryCode,
        });
      }
    }
  }
  const found = dist.get(toHub) ?? null;
  pathCache.set(key, found);
  return found;
}

/** Minutes from the centre of a town (where ATLAS places the stay) to its main station. */
export function stationAccessMin(place: Pick<TransportPlace, "settlementType">): number {
  if (place.settlementType === "city") return 12;
  if (place.settlementType === "town") return 8;
  return 6;
}

interface HubAttachment {
  hub: RailHub;
  /** Minutes and segments from the place to the hub's platform (excluding the boarding buffer). */
  segments: JourneySegment[];
  transfers: number;
}

/** How a place joins the rail network: it is a hub, sits inside a hub city, or is a regional train ride away. */
function attachments(place: TransportPlace, side: "from" | "to"): HubAttachment[] {
  if (!NETWORK_COUNTRIES.has(place.countryCode)) return [];
  const access: JourneySegment["kind"] = side === "from" ? "access" : "egress";
  const own = HUB_BY_ID.get(place.slug);
  if (own) return [{ hub: own, transfers: 0, segments: [{ kind: access, mode: "local-transit", minutes: stationAccessMin(place), label: side === "from" ? `To ${own.name}` : `From ${own.name}` }] }];
  const out: HubAttachment[] = [];
  const candidates = RAIL_HUBS.map((h) => ({ h, km: haversineKm(place.coordinates, { lat: h.lat, lng: h.lng }) }))
    .filter(({ h, km }) => h.countryCode === place.countryCode && km <= 120)
    .sort((a, b) => a.km - b.km)
    .slice(0, 2);
  for (const { h, km } of candidates) {
    const parentHub = place.parentSlug === h.id;
    if (km <= LOCAL_KM || (parentHub && km <= 25)) {
      const minutes = 8 + (km / (PROFILE.transit.localKmh / PROFILE.transit.detour)) * 60;
      out.push({ hub: h, transfers: 0, segments: [{ kind: access, mode: "local-transit", minutes, label: side === "from" ? `To ${h.name}` : `From ${h.name}` }] });
    } else if (RAIL_COUNTRIES.has(place.countryCode) && !waterAccess(place) && !roadOnly(place)) {
      const regional = (km / (TRANSIT_KMH[place.countryCode] ?? DEFAULT_TRANSIT_KMH)) * 60;
      const local = { kind: access, mode: "local-transit" as const, minutes: stationAccessMin(place), label: side === "from" ? "To the station" : "From the station" };
      const ride = { kind: "onboard" as const, mode: "regional-rail" as const, minutes: regional, label: side === "from" ? `Regional train to ${h.name}` : `Regional train from ${h.name}`, distanceKm: km * 1.2 };
      const change = { kind: "transfer" as const, mode: "regional-rail" as const, minutes: RAIL_TRANSFER_MIN, label: `Change at ${h.name}` };
      out.push({ hub: h, transfers: 1, segments: side === "from" ? [local, ride, change] : [change, ride, local] });
    }
  }
  return out;
}

function networkJourney(from: TransportPlace, to: TransportPlace, straightKm: number): Journey | null {
  if (straightKm < NETWORK_MIN_KM) return null;
  let best: Journey | null = null;
  for (const a of attachments(from, "from")) {
    for (const b of attachments(to, "to")) {
      if (a.hub.id === b.hub.id) continue;
      const path = railPath(a.hub.id, b.hub.id);
      if (!path) continue;
      // Services that use any high-speed section are high-speed trains (Frecciarossa, TGV, ICE, AVE).
      const highSpeed = path.highSpeedKm > 0;
      const mainMode: TransportMode = highSpeed ? "high-speed-rail" : "regional-rail";
      const longChain = path.hops > 3 ? 1 : 0;
      const segments: JourneySegment[] = [
        ...a.segments,
        { kind: "wait", mode: mainMode, minutes: path.crossBorder ? BORDER_RAIL_BUFFER_MIN : HSR_BOARDING_MIN, label: path.crossBorder ? "Check-in and border buffer" : "Boarding buffer" },
        { kind: "onboard", mode: mainMode, minutes: path.minutes, label: `${highSpeed ? "High-speed train" : "Intercity train"} ${a.hub.name} → ${b.hub.name}`, distanceKm: path.km * 1.1 },
        ...(longChain ? [{ kind: "transfer" as const, mode: mainMode, minutes: RAIL_TRANSFER_MIN, label: "Likely change of train" }] : []),
        ...b.segments,
      ];
      const distanceKm = segments.reduce((sum, s) => sum + (s.distanceKm ?? 0), 0);
      const journey = assemble(mainMode, segments, {
        distanceKm,
        transfers: a.transfers + b.transfers + longChain,
        confidence: "medium",
        notes: [
          `Estimated from the ${highSpeed ? "high-speed" : "intercity"} rail network between ${a.hub.name} and ${b.hub.name}. Not a timetable — check the operator for exact departures.`,
        ],
      });
      if (!best || journey.totalMin < best.totalMin) best = journey;
    }
  }
  return best;
}

// ─── Public estimate ───────────────────────────────────────────────────────

/** One labelled door-to-door estimate. Pure and deterministic. */
export function estimateJourney(from: TransportPlace, to: TransportPlace, mode: TravelMode): Journey {
  if (from.slug === to.slug) {
    return assemble(mode === "transit" ? "walk" : modeFor(mode), [], { distanceKm: 0, transfers: 0, confidence: "high", notes: ["Same place."] });
  }
  const straight = haversineKm(from.coordinates, to.coordinates);
  const islandHop = needsWaterTransfer(from as Place, to as Place);
  const lagoonHop = mode === "transit" && !islandHop && straight < 40 && (waterAccess(from) || waterAccess(to));
  const crossBorder = from.countryCode !== to.countryCode;
  const sameRegion = from.region === to.region && !crossBorder;
  const roadTransfer = mode === "transit" && !lagoonHop && (roadOnly(to) || roadOnly(from));

  if (mode === "transit" && straight < WALK_HOP_KM && !islandHop) {
    return legacyJourney(from, to, "walking", straight, { islandHop: false, crossBorder, sameRegion, roadTransfer: false });
  }
  if (mode === "transit" && !islandHop && !lagoonHop && !roadTransfer) {
    const network = networkJourney(from, to, straight);
    const regional = regionalJourney(from, to, straight, { crossBorder, sameRegion });
    // The long-haul placeholder only stands in where no rail line is known.
    if (network && (regional.mode === "flight" || network.totalMin < regional.totalMin)) return withMountainAccess(network, to);
    return regional;
  }
  if (lagoonHop) {
    const km = straight * 1.15;
    return assemble("ferry", [
      { kind: "access", mode: "walk", minutes: 5, label: "Walk to the pier or water-bus stop" },
      { kind: "wait", mode: "ferry", minutes: 10, label: "Wait for the next boat" },
      { kind: "onboard", mode: "ferry", minutes: (km / WATER_BUS_KMH) * 60, label: "Water bus / ferry", distanceKm: km },
    ], { distanceKm: km, transfers: 0, confidence: "medium", notes: ["Reached by water bus or ferry; the time is an estimate, not a timetable."] });
  }
  return legacyJourney(from, to, mode, straight, { islandHop, crossBorder, sameRegion, roadTransfer });
}

function modeFor(mode: TravelMode): TransportMode {
  return mode === "walking" ? "walk" : mode === "cycling" ? "cycle" : mode === "driving" ? "drive" : "local-transit";
}

function withMountainAccess(journey: Journey, to: TransportPlace): Journey {
  if (!(isAlpine(to as Place) && to.kind === "attraction")) return journey;
  const segments = [...journey.segments, { kind: "onboard" as const, mode: "cable" as const, minutes: 20, label: "Mountain railway or cable car" }];
  return assemble("mixed", segments, { distanceKm: journey.distanceKm, transfers: journey.transfers + 1, confidence: "low", notes: [...journey.notes, "Mountain access time is an estimate; cable cars and weather can change it."] });
}

/** Public transport between towns (or within one) at country-calibrated regional speeds. */
function regionalJourney(from: TransportPlace, to: TransportPlace, straight: number, ctx: { crossBorder: boolean; sameRegion: boolean }): Journey {
  return legacyJourney(from, to, "transit", straight, { islandHop: false, crossBorder: ctx.crossBorder, sameRegion: ctx.sameRegion, roadTransfer: false });
}

/**
 * The calibrated model ATLAS has always used (see travel-calibration tests), now decomposed into
 * access, waiting, onboard and transfer parts so the total is the sum of what it shows.
 */
function legacyJourney(
  from: TransportPlace,
  to: TransportPlace,
  mode: TravelMode,
  straight: number,
  ctx: { islandHop: boolean; crossBorder: boolean; sameRegion: boolean; roadTransfer: boolean },
): Journey {
  const effectiveMode: TravelMode = ctx.roadTransfer ? "driving" : mode;
  const profile = PROFILE[effectiveMode];
  const distanceKm = straight * (ctx.islandHop ? 1.15 : profile.detour);
  const notes: string[] = [];
  const segments: JourneySegment[] = [];
  let transfers = ctx.sameRegion ? 0 : 1;
  let confidence: Journey["confidence"] = "medium";

  let primary: TransportMode;
  if (ctx.islandHop) primary = "ferry";
  else if (effectiveMode === "driving") primary = "drive";
  else if (effectiveMode === "walking") primary = "walk";
  else if (effectiveMode === "cycling") primary = "cycle";
  else if (straight < LOCAL_KM) primary = "local-transit";
  else if (RAIL_COUNTRIES.has(from.countryCode) && RAIL_COUNTRIES.has(to.countryCode)) primary = "regional-rail";
  else primary = "bus";

  const overhead = ctx.islandHop ? 20 : ctx.sameRegion ? profile.overheadMin : effectiveMode === "walking" ? 0 : 20;
  if (overhead) {
    segments.push({ kind: "access", mode: effectiveMode === "driving" ? "drive" : "walk", minutes: overhead / 2, label: effectiveMode === "driving" ? "Pick-up and parking" : "To the stop or station" });
    segments.push({ kind: "wait", mode: primary, minutes: overhead / 2, label: effectiveMode === "driving" ? "Loading and departure" : "Waiting for a departure" });
  }
  let onboard = ctx.islandHop ? (distanceKm / 22) * 60 : movingMinutes(straight, effectiveMode, from, to);
  const climb = from.kind === "destination" && to.kind === "destination" ? elevationGainM(from, to) : 0;
  if (climb >= CLIMB_THRESHOLD_M) {
    onboard += Math.min((climb / 1000) * CLIMB_MIN_PER_KM, straight);
    notes.push("Includes extra time for the climb between valley and mountain towns.");
  }

  // Hundreds of kilometres overland or by sea at regional speeds is not a usable plan; fly between the nearest airports.
  const leg = straight > 350 && mode === "transit" ? flightLeg(from, to) : null;
  if (leg) {
    segments.length = 0;
    primary = "flight";
    segments.push({ kind: "access", mode: "drive", minutes: leg.accessMin, label: `To ${leg.fromAirport.name} (${leg.fromAirport.iata})` });
    segments.push({ kind: "wait", mode: "flight", minutes: 90, label: "Check-in, security and boarding" });
    segments.push({ kind: "onboard", mode: "flight", minutes: leg.flightMin, label: `Flight ${leg.fromAirport.iata} → ${leg.toAirport.iata}`, distanceKm: leg.airKm });
    segments.push({ kind: "egress", mode: "drive", minutes: leg.egressMin, label: `Baggage and transfer from ${leg.toAirport.iata} to ${to.name}` });
    transfers = Math.max(transfers, 1);
    confidence = "low";
    notes.push(
      `Assumes a flight from ${leg.fromAirport.name} (${leg.fromAirport.iata}, about ${Math.round(leg.fromKm)} km from ${from.name}) to ${leg.toAirport.name} (${leg.toAirport.iata}, about ${Math.round(leg.toKm)} km from ${to.name}). Airports are from OurAirports; whether this route is flown, and its times, are unverified.`,
    );
    if (ctx.islandHop && Math.max(leg.fromKm, leg.toKm) > ISLAND_AIRPORT_KM) {
      segments.push({ kind: "transfer", mode: "ferry", minutes: 75, label: "Boat connection between the island and the airport" });
      transfers += 1;
    }
  } else if (ctx.islandHop) {
    segments.push({ kind: "onboard", mode: "ferry", minutes: onboard, label: "Ferry, boat or island transfer", distanceKm });
    segments.push({ kind: "transfer", mode: "ferry", minutes: 75, label: "Pier, check-in and connection buffer" });
    transfers += 1;
    confidence = "low";
    notes.push("This hop likely needs a ferry, boat or island transfer. The connection is unverified.");
  } else {
    segments.push({ kind: "onboard", mode: primary, minutes: onboard, label: TRANSPORT_LABEL[primary], distanceKm });
    if (straight > 350) {
      const total = segments.reduce((a, s) => a + s.minutes, 0);
      if (total < 240) segments.push({ kind: "wait", mode: primary, minutes: 240 - total, label: "Long-haul buffer" });
      confidence = "low";
      notes.push(
        mode === "transit"
          ? "This is a long-haul overland transfer (no practical flight between nearby airports with scheduled service). Times are unverified."
          : "This is a long-haul transfer. Times are unverified.",
      );
    }
  }
  if (ctx.crossBorder) {
    segments.push({ kind: "transfer", mode: primary, minutes: 40, label: "Cross-border change and waiting" });
    transfers += 1;
    notes.push("Cross-border travel includes an estimated transfer and waiting buffer.");
  }
  if (!leg && from.countryCode === "TH" && to.countryCode === "TH" && from.region !== to.region && (from.category === "beach" || to.category === "beach" || from.slug.startsWith("ko-") || to.slug.startsWith("ko-"))) {
    segments.push({ kind: "transfer", mode: "mixed", minutes: 90, label: "Road, pier or boat connection" });
    transfers += 1;
    confidence = "low";
    notes.push("Travel between Thai beach regions often needs a road, pier or boat connection. This time is unverified.");
  }
  if (isAlpine(to as Place) && to.kind === "attraction") {
    segments.push({ kind: "onboard", mode: "cable", minutes: 20, label: "Mountain railway or cable car" });
    notes.push("Mountain access time is included as an estimate; cable cars and weather can change it.");
  }
  if (effectiveMode === "walking" && distanceKm > 8) {
    const walk = segments.find((s) => s.kind === "onboard");
    if (walk) walk.minutes = Math.max(walk.minutes, (distanceKm / 4.5) * 60);
    notes.push("This distance is long on foot.");
  }
  if (effectiveMode === "cycling" && distanceKm > 40) notes.push("This is a long ride for one day.");
  if (ctx.roadTransfer) notes.push("This place is usually reached by taxi, car or tour, so the time assumes a road transfer.");
  notes.unshift(
    primary === "drive" || primary === "walk" || primary === "cycle"
      ? "Estimated from map distance and typical speeds. Not a verified road route."
      : "Estimated from map distance and typical public-transport speeds. Not a verified timetable.",
  );

  const journey = assemble(segments.some((s) => s.mode === "cable") ? "mixed" : primary, segments, { distanceKm, transfers, confidence, notes });
  if (journey.totalMin < 5) {
    return assemble(journey.mode, [...journey.segments, { kind: "access", mode: "walk", minutes: 5 - journey.totalMin, label: "Getting going" }], { distanceKm, transfers, confidence, notes });
  }
  return journey;
}

/** Below this airport-to-airport distance a scheduled flight rarely beats the ground. */
const MIN_FLIGHT_KM = 250;
/** Taxi, take-off and landing on top of cruise time. */
const FLIGHT_TAXI_MIN = 25;
const AIRPORT_KERB_MIN = 15;
/** An island whose airport is farther than this is assumed to be reached from a mainland or neighbouring airport by boat. */
const ISLAND_AIRPORT_KM = 25;
const BAGGAGE_MIN = 20;

/**
 * A flight between the airports a traveller would use at each end, or `null` when either end has no
 * airport within reach, both share one airport, or the airports are too close for a flight to make sense.
 */
function flightLeg(from: TransportPlace, to: TransportPlace) {
  const a = airportFor(from);
  const b = airportFor(to);
  if (!a || !b || a.airport.iata === b.airport.iata) return null;
  const airKm = haversineKm(a.airport.coordinates, b.airport.coordinates);
  if (airKm < MIN_FLIGHT_KM) return null;
  const road = (km: number, place: TransportPlace) => movingMinutes(km, "driving", place, place);
  return {
    fromAirport: a.airport,
    toAirport: b.airport,
    fromKm: a.km,
    toKm: b.km,
    airKm,
    accessMin: road(a.km, from) + AIRPORT_KERB_MIN,
    flightMin: (airKm / 750) * 60 + FLIGHT_TAXI_MIN,
    egressMin: BAGGAGE_MIN + road(b.km, to),
  };
}

const TRANSPORT_LABEL: Record<TransportMode, string> = {
  "high-speed-rail": "High-speed train",
  "regional-rail": "Regional train",
  "local-transit": "Metro, tram, bus or water bus",
  bus: "Bus or coach",
  ferry: "Ferry",
  cable: "Cable car",
  walk: "Walk",
  cycle: "Bike",
  drive: "Car or taxi",
  flight: "Flight",
  mixed: "Mixed modes",
};
