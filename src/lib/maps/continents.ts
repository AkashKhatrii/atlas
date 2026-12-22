/** Framing boxes for the continent picker: [west, south, east, north]. Used only to frame and constrain the map view. */
export const CONTINENTS = [
  { id: "europe", name: "Europe", bounds: [-25, 34, 45, 71.5] },
  { id: "asia", name: "Asia", bounds: [25, -11, 150, 62] },
  // Reaches east to Mauritius and the Seychelles.
  { id: "africa", name: "Africa", bounds: [-19, -36, 64, 38] },
  { id: "north-america", name: "North America", bounds: [-168, 7, -52, 72] },
  { id: "south-america", name: "South America", bounds: [-82, -56, -34, 13] },
  { id: "oceania", name: "Oceania", bounds: [110, -48, 180, 0] },
  { id: "world", name: "Whole world", bounds: [-180, -58, 180, 78] },
] as const satisfies readonly { id: string; name: string; bounds: readonly [number, number, number, number] }[];

export type ContinentId = (typeof CONTINENTS)[number]["id"];
export type Continent = (typeof CONTINENTS)[number];

export const continentById = (id: ContinentId): Continent => CONTINENTS.find((c) => c.id === id) ?? CONTINENTS[0];

/** Countries ATLAS has curated places for, by continent. Used to tell people when a continent has none yet. */
export const CURATED_CONTINENTS: ReadonlySet<ContinentId> = new Set(["europe", "africa", "asia", "world"]);

const contains = (b: readonly number[], lng: number, lat: number) => lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];

/** The continent to show a point in: the current one if it already contains it, else the first that does. */
export function continentFor(lng: number, lat: number, current: ContinentId): ContinentId {
  if (contains(continentById(current).bounds, lng, lat)) return current;
  return CONTINENTS.find((c) => contains(c.bounds, lng, lat))?.id ?? "world";
}
