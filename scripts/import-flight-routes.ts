/**
 * Nonstop passenger routes and served airports from WhatFliesWhere (CC BY 4.0,
 * https://whatflieswhere.com/data/routes).
 *
 *   npm run data:flights
 *
 * Output: src/data/generated/flight-routes.generated.json
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";

const AIRPORTS_URL = "https://whatflieswhere.com/data/airports.csv";
const ROUTES_URL = "https://whatflieswhere.com/data/routes.csv";

/** Minimal RFC 4180 line parser: quoted fields may contain commas and doubled quotes. */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function parseTable(csv: string) {
  const [header, ...rows] = csv.split(/\r?\n/).filter(Boolean);
  const cols = parseLine(header);
  const at = (name: string) => cols.indexOf(name);
  return { rows: rows.map(parseLine), at };
}

async function main() {
  const root = path.resolve(__dirname, "..");
  const headers = { "User-Agent": "ATLAS travel planner data import" };

  const airportsRes = await fetch(AIRPORTS_URL, { headers });
  if (!airportsRes.ok) throw new Error(`WhatFliesWhere airports download failed: ${airportsRes.status}`);
  const { rows: airportRows, at: aAt } = parseTable(await airportsRes.text());

  const airports = airportRows
    .filter((r) => {
      const iata = r[aAt("iata")];
      return iata.length === 3 && r[aAt("city")] && r[aAt("country_code")];
    })
    .map((r) => ({
      iata: r[aAt("iata")],
      city: r[aAt("city")],
      countryCode: r[aAt("country_code")],
    }))
    .sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.iata.localeCompare(b.iata));

  const iataSet = new Set(airports.map((a) => a.iata));

  const routesRes = await fetch(ROUTES_URL, { headers });
  if (!routesRes.ok) throw new Error(`WhatFliesWhere routes download failed: ${routesRes.status}`);
  const { rows: routeRows, at: rAt } = parseTable(await routesRes.text());

  const asOf = routeRows[0]?.[rAt("as_of")] ?? "";
  const routes = routeRows
    .filter((r) => iataSet.has(r[rAt("from_iata")]) && iataSet.has(r[rAt("to_iata")]))
    .map((r) => `${r[rAt("from_iata")]}>${r[rAt("to_iata")]}`);

  const out = {
    source: "WhatFliesWhere",
    sourceUrl: "https://whatflieswhere.com/data/routes",
    license: "CC BY 4.0",
    asOf,
    airports,
    routes,
  };

  await writeFile(path.join(root, "src/data/generated/flight-routes.generated.json"), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`Wrote ${airports.length} airports and ${routes.length} routes (asOf ${asOf}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});