/**
 * Imports recorded opening hours for curated places from OpenStreetMap.
 *
 *   npm run data:hours            # look up places not imported yet (resumable)
 *   npm run data:hours -- --all   # refresh every place
 *
 * Each place is matched to OSM features carrying the same Wikidata ID near its
 * catalogue coordinates, so hours are never borrowed from a neighbouring venue.
 * The raw `opening_hours` tag is compiled into a weekly schedule per month
 * (holidays aside), which the planner and timeline evaluate for trip dates.
 *
 * Output: src/data/generated/opening-hours.generated.json (committed).
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import OpeningHours from "opening_hours";
import { catalogs } from "../src/data/catalog";
import generatedPlaces from "../src/data/generated/places.generated.json";
import type { MinuteRange, OpeningSchedule } from "../src/lib/opening-hours";
import type { PlaceFacts } from "../src/types/domain";

process.env.TZ = "UTC";

const OUT = path.join(process.cwd(), "src/data/generated/opening-hours.generated.json");
const ENDPOINTS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter"];
const BATCH = 10;
const RADIUS_M = 1500;
const REFERENCE_YEAR = 2027;
const DAY_MS = 86_400_000;

interface Target {
  slug: string;
  qid: string;
  lat: number;
  lon: number;
  countryCode: string;
}

interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Record<string, string>;
}

export interface GeneratedHours {
  label: string;
  sourceUrl: string;
  asOf: string;
  schedule?: OpeningSchedule[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function overpass(query: string): Promise<OsmElement[] | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "atlas-travel-planner/1.0 (opening hours import)" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { elements: OsmElement[] };
      return json.elements;
    } catch (error) {
      console.warn(`[hours] ${endpoint} failed (${(error as Error).message}); retrying`);
      await sleep(3000 * 2 ** attempt);
    }
  }
  return null;
}

async function save(out: Record<string, GeneratedHours>) {
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(OUT, `${JSON.stringify(sorted, null, 1)}\n`);
}

/** The Monday of the second week of each month: a regular week, clear of month-end holidays. */
function sampleMonday(month: number): number {
  const date = new Date(Date.UTC(REFERENCE_YEAR, month - 1, 8));
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  return date.getTime();
}

const nominatimFor = (target: Target) => ({
  lat: String(target.lat),
  lon: String(target.lon),
  address: { country_code: target.countryCode.toLowerCase(), state: "" },
});

function compile(raw: string, target: Target): OpeningSchedule[] | undefined {
  const nominatim = nominatimFor(target);
  let oh: OpeningHours;
  try {
    oh = new OpeningHours(raw, nominatim);
  } catch {
    // Holiday rules need per-country data the parser may lack; the regular week is still usable.
    const regular = raw
      .split(";")
      .filter((rule) => !/\b(PH|SH)\b/.test(rule))
      .join(";");
    try {
      oh = new OpeningHours(regular, nominatim);
    } catch {
      return undefined;
    }
  }

  const byWeek = new Map<string, OpeningSchedule>();
  let anyOpen = false;
  for (let month = 1; month <= 12; month++) {
    const monday = sampleMonday(month);
    const week: MinuteRange[][] = [];
    for (let d = 0; d < 7; d++) {
      const from = monday + d * DAY_MS;
      const ranges: MinuteRange[] = [];
      for (const [start, end, unknown] of oh.getOpenIntervals(new Date(from), new Date(from + DAY_MS))) {
        if (unknown) continue;
        const open = Math.max(0, Math.round((start.getTime() - from) / 60_000));
        const close = Math.min(1440, Math.round((end.getTime() - from) / 60_000));
        if (close <= open) continue;
        const last = ranges.at(-1);
        if (last && open <= last[1]) last[1] = Math.max(last[1], close);
        else ranges.push([open, close]);
      }
      if (ranges.length) anyOpen = true;
      week.push(ranges);
    }
    const key = JSON.stringify(week);
    const entry = byWeek.get(key);
    if (entry) entry.months.push(month);
    else byWeek.set(key, { months: [month], week });
  }
  // A tag that never yields a known open interval (comments only, "by appointment") is not a schedule.
  if (!anyOpen && !/\b(off|closed)\b/i.test(raw)) return undefined;
  return [...byWeek.values()];
}

function prettify(raw: string, target: Target): string {
  try {
    return new OpeningHours(raw, nominatimFor(target)).prettifyValue();
  } catch {
    return raw;
  }
}

async function main() {
  const facts = generatedPlaces as Record<string, { facts: PlaceFacts }>;
  const targets: Target[] = [];
  for (const [countryCode, { entries }] of Object.entries(catalogs)) {
    for (const entry of entries) {
      const gen = facts[entry.slug]?.facts;
      if (!gen?.wikidataId || entry.kind === "destination") continue;
      targets.push({ slug: entry.slug, qid: gen.wikidataId, lat: gen.coordinates.lat, lon: gen.coordinates.lng, countryCode });
    }
  }
  // Saved after every batch, so an interrupted run resumes where it stopped.
  const out: Record<string, GeneratedHours> = process.argv.includes("--all")
    ? {}
    : JSON.parse(await readFile(OUT, "utf8").catch(() => "{}"));
  const done = new Set(JSON.parse(await readFile(`${OUT}.checked`, "utf8").catch(() => "[]")) as string[]);
  const pending = process.argv.includes("--all") ? targets : targets.filter((t) => !done.has(t.slug));
  console.log(`[hours] ${pending.length} of ${targets.length} places to look up`);

  const asOf = new Date().toISOString().slice(0, 10);
  const failed: string[] = [];
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    const clauses = batch.map((t) => `nwr(around:${RADIUS_M},${t.lat},${t.lon})["wikidata"="${t.qid}"]["opening_hours"];`).join("");
    const elements = await overpass(`[out:json][timeout:80];(${clauses});out tags;`);
    if (!elements) {
      failed.push(...batch.map((t) => t.slug));
      console.warn(`[hours] skipped ${batch.length} places after repeated failures`);
      continue;
    }
    for (const target of batch) {
      done.add(target.slug);
      const match = elements.find((el) => el.tags?.wikidata === target.qid && el.tags.opening_hours);
      if (!match?.tags) continue;
      const raw = match.tags.opening_hours.trim();
      out[target.slug] = {
        label: prettify(raw, target),
        sourceUrl: `https://www.openstreetmap.org/${match.type}/${match.id}`,
        asOf,
        schedule: compile(raw, target),
      };
    }
    await save(out);
    await writeFile(`${OUT}.checked`, JSON.stringify([...done].sort()));
    console.log(`[hours] ${Math.min(i + BATCH, pending.length)}/${pending.length} looked up, ${Object.keys(out).length} with hours`);
    await sleep(1500);
  }

  await save(out);
  console.log(`[hours] ${Object.keys(out).length} places with hours in ${path.relative(process.cwd(), OUT)}`);
  if (failed.length) console.warn(`[hours] ${failed.length} places not reached; run again to retry them.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
