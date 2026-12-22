import type { ExpressionSpecification, Map as MlMap } from "maplibre-gl";

/**
 * Illustrated stickers shown on country labels, keyed by ISO 3166-1 alpha-2 code.
 * Artwork lives in /public/landmarks/<code>.webp (112 px, drawn at 2x).
 */
export const COUNTRY_LANDMARKS: Record<string, string> = {
  AT: "Hallstatt and the Austrian Alps",
  BE: "Atomium, Brussels",
  BG: "Rila Monastery",
  CH: "Matterhorn and the Swiss Alps",
  CZ: "Prague Castle and Charles Bridge",
  DE: "Brandenburg Gate, Berlin",
  DK: "Nyhavn, Copenhagen",
  EE: "Tallinn old town",
  ES: "Sagrada Família, Barcelona",
  FI: "Northern lights over Lapland",
  FR: "Eiffel Tower, Paris",
  GB: "Big Ben, London",
  GR: "Parthenon, Athens",
  HR: "Dubrovnik city walls",
  HU: "Hungarian Parliament, Budapest",
  IE: "Cliffs of Moher",
  IS: "Waterfalls and geysers",
  IT: "Colosseum, Rome",
  ME: "Bay of Kotor",
  MT: "Valletta harbour",
  NL: "Windmills and tulips",
  NO: "Norwegian fjords",
  PL: "Wawel Castle, Kraków",
  PT: "Lisbon tram and Belém Tower",
  RO: "Bran Castle, Transylvania",
  SE: "Gamla Stan, Stockholm",
  SI: "Lake Bled",
  SK: "High Tatras",
  TR: "Balloons over Cappadocia",
};

const PREFIX = "landmark-";
const LANDMARK_CODES = Object.keys(COUNTRY_LANDMARKS);
/** Above this zoom the map is about places, not countries, so the stickers step aside. */
export const LANDMARK_MAX_ZOOM = 7;

const hasLandmark: ExpressionSpecification = ["in", ["get", "iso_a2"], ["literal", LANDMARK_CODES]];

/** `icon-image` for the OpenMapTiles country label layer. */
export const landmarkIcon: ExpressionSpecification = [
  "step",
  ["zoom"],
  ["case", hasLandmark, ["concat", PREFIX, ["get", "iso_a2"]], ""],
  LANDMARK_MAX_ZOOM,
  "",
];

/** Puts the country name under its sticker, or on the point when there is none. */
export const landmarkTextAnchor: ExpressionSpecification = [
  "step",
  ["zoom"],
  ["case", hasLandmark, "top", "center"],
  LANDMARK_MAX_ZOOM,
  "center",
];

const decoded = new Map<string, Promise<HTMLImageElement | ImageBitmap | null>>();

/**
 * Loads sticker artwork on demand, the first time the style asks for it. A sticker that
 * fails to load is logged and skipped; the country name still shows.
 */
export function registerLandmarkImages(map: MlMap): void {
  map.setMissingStyleImageResolver(async (id) => {
    if (!id.startsWith(PREFIX)) return;
    const code = id.slice(PREFIX.length);
    if (!COUNTRY_LANDMARKS[code]) return;
    let image = decoded.get(code);
    if (!image) {
      image = map
        .loadImage(`/landmarks/${code}.webp`)
        .then((res) => res.data)
        .catch((e: unknown) => {
          console.warn(`[atlas] landmark ${code} failed to load`, e);
          decoded.delete(code);
          return null;
        });
      decoded.set(code, image);
    }
    const data = await image;
    // The style may have been swapped (map style switch) or the map removed meanwhile.
    if (data && map.style && !map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 });
  });
}
