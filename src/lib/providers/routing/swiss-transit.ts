import { haversineKm } from "@/lib/geo";
import type { ProviderRoute, RouteRequest, RouteSection, RoutingProvider } from "@/features/routing/types";

/**
 * Swiss public transport timetable via transport.opendata.ch (keyless,
 * official SBB/opentransportdata.swiss timetable data). Returns real
 * scheduled connections; fares are not provided by this API.
 */
const BASE = "https://transport.opendata.ch/v1";

interface OdLocation {
  name: string | null;
  coordinate: { x: number | null; y: number | null } | null;
}
interface OdStop {
  station: OdLocation;
  arrival: string | null;
  departure: string | null;
}
interface OdSection {
  journey: { name: string | null; category: string | null; number: string | null; operator: string | null; passList: OdStop[] } | null;
  walk: { duration: number | null } | null;
  departure: OdStop;
  arrival: OdStop;
}
interface OdConnection {
  duration: string;
  transfers: number;
  from: OdStop;
  to: OdStop;
  sections: OdSection[];
}

/** "00d01h05:00" → minutes */
function parseDuration(d: string): number {
  const m = /(\d+)d(\d+):(\d+):(\d+)/.exec(d.replace("h", ":"));
  if (!m) return NaN;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

const pointOf = (loc: OdLocation): [number, number] | null =>
  loc.coordinate?.x != null && loc.coordinate?.y != null ? [loc.coordinate.y, loc.coordinate.x] : null;

// The public API is rate limited; keep requests polite: few in flight, spaced out, retried on 429.
const MAX_CONCURRENT = 2;
const MIN_SPACING_MS = 450;
let active = 0;
let lastStart = 0;
const waiters: (() => void)[] = [];

/** Waits for a request slot. A caller that gives up (aborts) leaves the queue and never keeps a slot. */
async function acquire(signal?: AbortSignal) {
  while (active >= MAX_CONCURRENT) {
    signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const wake = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        const i = waiters.indexOf(wake);
        if (i !== -1) waiters.splice(i, 1);
        reject(signal!.reason);
      };
      waiters.push(wake);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
  active++;
  try {
    const wait = lastStart + MIN_SPACING_MS - Date.now();
    lastStart = Math.max(Date.now(), lastStart + MIN_SPACING_MS);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    signal?.throwIfAborted();
  } catch (e) {
    release();
    throw e;
  }
}
function release() {
  active--;
  waiters.shift()?.();
}

/** Earliest date the API reported as outside its published timetable. */
let firstUnpublishedDate: string | null = null;

async function fetchConnections(req: RouteRequest, date: string | null, signal?: AbortSignal) {
  if (date && firstUnpublishedDate && date >= firstUnpublishedDate) return null;
  const params = new URLSearchParams({
    from: req.from.transitStop!,
    to: req.to.transitStop!,
    limit: "4",
    time: "09:00",
  });
  if (date) params.set("date", date);

  for (let attempt = 0; ; attempt++) {
    await acquire(signal);
    let res: Response;
    try {
      res = await fetch(`${BASE}/connections?${params}`, { signal, headers: { Accept: "application/json" } });
    } finally {
      release();
    }
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { connections?: OdConnection[]; errors?: { message: string }[] };
    if (!res.ok) {
      const outside = data.errors?.some((e) => /outside of loaded timetable window/i.test(e.message));
      if (outside) {
        if (date && (!firstUnpublishedDate || date < firstUnpublishedDate)) firstUnpublishedDate = date;
        return null;
      }
      throw new Error(res.status === 429 ? "timetable service is busy (rate limited)" : `transport.opendata.ch responded ${res.status}`);
    }
    return data.connections ?? [];
  }
}

/** Next date after today falling on the same weekday as `iso`. */
function sameWeekdaySoon(iso: string): string {
  const target = new Date(`${iso}T00:00:00Z`).getUTCDay();
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() !== target);
  return d.toISOString().slice(0, 10);
}

export const swissTransitProvider: RoutingProvider = {
  info: {
    id: "swiss-opendata",
    name: "Swiss public transport timetable",
    attribution: "Timetable data: opentransportdata.swiss via transport.opendata.ch",
    url: "https://transport.opendata.ch",
  },
  ttlMinutes: 30,
  // Only query with curated stop names; free-text place names can resolve to the wrong station.
  supports: (req) =>
    req.mode === "transit" &&
    req.from.countryCode === "CH" &&
    req.to.countryCode === "CH" &&
    Boolean(req.from.transitStop && req.to.transitStop) &&
    req.from.transitStop !== req.to.transitStop,
  async route(req, signal): Promise<ProviderRoute> {
    const notes: string[] = [];
    const today = new Date().toISOString().slice(0, 10);
    let date = req.date ?? null;
    if (date && date < today) {
      notes.push(`Selected date ${date} is in the past; showing today's timetable.`);
      date = today;
    }

    let scheduleBasis: "requested-date" | "reference-date" = "requested-date";
    let connections = await fetchConnections(req, date, signal);
    if ((connections === null || connections.length === 0) && date) {
      const reference = sameWeekdaySoon(date);
      connections = await fetchConnections(req, reference, signal);
      scheduleBasis = "reference-date";
      notes.push(
        `The timetable for ${date} isn't published yet. Times shown are a real connection on ${reference} (same weekday) for reference — check again closer to travel.`,
      );
    }
    if (!connections || connections.length === 0) throw new Error("No public transport connection found");

    // Choose the fastest of the first few connections after 09:00.
    const best = [...connections].sort((a, b) => parseDuration(a.duration) - parseDuration(b.duration))[0];

    const geometry: [number, number][] = [];
    const sections: RouteSection[] = [];
    for (const s of best.sections) {
      if (s.journey) {
        for (const stop of s.journey.passList) {
          const pt = pointOf(stop.station);
          if (pt) geometry.push(pt);
        }
        const label = [s.journey.category, s.journey.number].filter(Boolean).join(" ") || s.journey.name || "Service";
        sections.push({
          kind: "ride",
          label,
          category: s.journey.category ?? undefined,
          from: s.departure.station.name ?? "",
          to: s.arrival.station.name ?? "",
          departure: s.departure.departure ?? undefined,
          arrival: s.arrival.arrival ?? undefined,
          operator: s.journey.operator ?? undefined,
        });
      } else if (s.walk) {
        const a = pointOf(s.departure.station);
        const b = pointOf(s.arrival.station);
        if (a) geometry.push(a);
        if (b) geometry.push(b);
        sections.push({
          kind: "walk",
          label: `Walk${s.walk.duration ? ` ${Math.round(s.walk.duration / 60)} min` : ""}`,
          from: s.departure.station.name ?? "",
          to: s.arrival.station.name ?? "",
        });
      }
    }

    // Distance along the sequence of served stops (approximates track distance).
    let distanceKm = 0;
    for (let i = 1; i < geometry.length; i++) {
      distanceKm += haversineKm({ lng: geometry[i - 1][0], lat: geometry[i - 1][1] }, { lng: geometry[i][0], lat: geometry[i][1] });
    }
    notes.push("Distance measured along served stops. Fares are not provided by this timetable source — check sbb.ch.");

    return {
      fromSlug: req.from.slug,
      toSlug: req.to.slug,
      mode: "transit",
      distanceKm: Math.round(distanceKm * 10) / 10,
      durationMin: parseDuration(best.duration),
      geometry:
        geometry.length >= 2
          ? geometry
          : [
              [req.from.coordinates.lng, req.from.coordinates.lat],
              [req.to.coordinates.lng, req.to.coordinates.lat],
            ],
      departure: best.from.departure ?? undefined,
      arrival: best.to.arrival ?? undefined,
      transfers: best.transfers,
      sections,
      fare: null,
      provider: this.info,
      verification: "live",
      scheduleBasis,
      notes,
    };
  },
};
