/**
 * Airports with scheduled passenger service in the countries ATLAS covers,
 * from OurAirports (public domain, https://ourairports.com/data/).
 *
 *   npm run data:airports
 *
 * Output: src/data/generated/airports.generated.json
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const SOURCE = "https://davidmegginson.github.io/ourairports-data/airports.csv";
const TYPES = new Set(["large_airport", "medium_airport", "small_airport"]);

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

async function main() {
  const root = path.resolve(__dirname, "..");
  const countries = JSON.parse(await readFile(path.join(root, "src/data/generated/countries.generated.json"), "utf8")) as { code: string }[];
  const covered = new Set(countries.map((c) => c.code));

  const res = await fetch(SOURCE, { headers: { "User-Agent": "ATLAS travel planner data import" } });
  if (!res.ok) throw new Error(`OurAirports download failed: ${res.status}`);
  const [header, ...rows] = (await res.text()).split(/\r?\n/).filter(Boolean);
  const cols = parseLine(header);
  const at = (name: string) => cols.indexOf(name);

  const airports = rows
    .map(parseLine)
    .filter((r) => TYPES.has(r[at("type")]) && r[at("scheduled_service")] === "yes" && r[at("iata_code")] && covered.has(r[at("iso_country")]))
    .map((r) => ({
      iata: r[at("iata_code")],
      name: r[at("name")],
      municipality: r[at("municipality")] || undefined,
      countryCode: r[at("iso_country")],
      size: r[at("type")].replace("_airport", "") as "large" | "medium" | "small",
      coordinates: { lat: Number(Number(r[at("latitude_deg")]).toFixed(4)), lng: Number(Number(r[at("longitude_deg")]).toFixed(4)) },
    }))
    .sort((a, b) => a.countryCode.localeCompare(b.countryCode) || a.iata.localeCompare(b.iata));

  const out = { source: "OurAirports (public domain)", sourceUrl: "https://ourairports.com/data/", retrievedAt: new Date().toISOString().slice(0, 10), airports };
  await writeFile(path.join(root, "src/data/generated/airports.generated.json"), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`Wrote ${airports.length} airports in ${new Set(airports.map((a) => a.countryCode)).size} countries.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
