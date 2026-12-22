import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { getMapProvider, type MapTileProvider } from "@/lib/providers/maps";
import { landmarkIcon, landmarkTextAnchor } from "./landmarks";

export type MapMode = "classic" | "terrain" | "illustrated" | "cartoon" | "globe";

export const GLOBE_ATTRIBUTION = "NASA Blue Marble / GIBS";

/** Globe picking is Explore-only. Maps that do not offer country cards stay on Classic. */
export function atlasMapMode(mode: MapMode, globePicking: boolean): MapMode {
  return mode === "globe" && !globePicking ? "classic" : mode;
}

/** Framing a country or place needs Classic markers. Globe stays on the world view. */
export function mapModeAfterExploreFocus(mode: MapMode): MapMode {
  return mode === "globe" ? "classic" : mode;
}

/**
 * Trip maps hide Globe and display Classic when Globe is persisted.
 * Clicking that displayed Classic must not overwrite the saved Globe preference.
 */
export function mapModeAfterSwitchClick(persisted: MapMode, picked: MapMode, globeAllowed: boolean): MapMode {
  if (!globeAllowed && persisted === "globe" && picked === "classic") return "globe";
  return picked;
}

/** Photo-real globe. `fallback` draws the Classic vector look instead when the NASA tiles fail. */
export function buildGlobeStyle(fallback: boolean, dark = false): StyleSpecification {
  if (fallback) {
    const classic = buildAtlasStyle(getMapProvider(), "classic", dark);
    return { ...classic, projection: { type: "globe" } };
  }
  return {
    version: 8,
    name: "ATLAS globe",
    projection: { type: "globe" },
    glyphs: getMapProvider().glyphs,
    sources: {
      "blue-marble": {
        type: "raster",
        tiles: [
          "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
        ],
        tileSize: 256,
        maxzoom: 8,
        attribution: GLOBE_ATTRIBUTION,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#02030a", "background-opacity": 0 } },
      { id: "blue-marble", type: "raster", source: "blue-marble" },
    ],
    sky: {
      "sky-color": "#070b16",
      "horizon-color": "#8fbeff",
      "fog-color": "#070b16",
      "sky-horizon-blend": 0.5,
      "horizon-fog-blend": 0.5,
      "fog-ground-blend": 0.9,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0],
    },
  };
}

/** Cartographic palette, derived from the ATLAS design tokens. */
export const MAP_COLORS = {
  land: "#F3F0E5",
  landLow: "#EEEBDD",
  sea: "#D5E4E9",
  lake: "#CADDE3",
  waterLine: "#A9C1CA",
  waterLabel: "#5F8593",
  wood: "#DCE3CF",
  grass: "#E6EAD8",
  park: "#DEE6D2",
  ice: "#F8FAF9",
  iceLine: "#CFDCE1",
  rock: "#E7E2D5",
  residential: "#EAE5D6",
  building: "#E2DCCB",
  motorway: "#DCC59A",
  motorwayCasing: "#C9B08A",
  road: "#FFFFFF",
  roadCasing: "#DDD6C5",
  rail: "#A39E90",
  border: "#8E9A86",
  borderHalo: "#DFE6D6",
  canton: "#B8BDAC",
  labelCountry: "#55624F",
  labelCity: "#2E3A31",
  labelTown: "#4D574A",
  labelPeak: "#7A6B5A",
  halo: "#F7F6F0",
};

type Palette = typeof MAP_COLORS;

/** Vintage travel-poster palette: deep teal sea, parchment land, brown ink, with muted natural colours for landcover. */
export const ILLUSTRATED_COLORS: Palette = {
  land: "#F1E2BF",
  landLow: "#F1E2BF",
  sea: "#215D66",
  lake: "#3B7B82",
  waterLine: "#3B7B82",
  waterLabel: "#D7EAE3",
  wood: "#A8BA84",
  grass: "#D3D9A3",
  park: "#B9C78F",
  ice: "#F7FAF8",
  iceLine: "#AFC9D0",
  rock: "#CDBEA4",
  residential: "#E8D3AA",
  building: "#DCC59A",
  motorway: "#C99A68",
  motorwayCasing: "#A97D52",
  road: "#FBF2DA",
  roadCasing: "#D6BF92",
  rail: "#7B4F31",
  border: "#A57E55",
  borderHalo: "#E8D4A8",
  canton: "#C4A67C",
  labelCountry: "#6A4529",
  labelCity: "#3A2818",
  labelTown: "#5A4330",
  labelPeak: "#7A5A3C",
  halo: "#F6EACB",
};

/** Flat, bright "game board" palette: fresh green land, cyan sea, white foam coasts, no relief. */
export const CARTOON_COLORS: Palette = {
  land: "#D3EAA4",
  landLow: "#D3EAA4",
  sea: "#93D6EE",
  lake: "#8FD5EC",
  waterLine: "#4FAFD3",
  waterLabel: "#1F6F93",
  wood: "#B3D98A",
  grass: "#C7E59C",
  park: "#BDE095",
  ice: "#FFFFFF",
  iceLine: "#B9E2F2",
  rock: "#E4DABF",
  residential: "#F1E7C6",
  building: "#E9D8AE",
  motorway: "#F5C67F",
  motorwayCasing: "#E2A75E",
  road: "#FFFFFF",
  roadCasing: "#E3DABD",
  rail: "#9C8B78",
  border: "#79A45E",
  borderHalo: "#F4FAE6",
  canton: "#A9C98F",
  labelCountry: "#3E6A2C",
  labelCity: "#22331F",
  labelTown: "#3B4A36",
  labelPeak: "#6E604E",
  halo: "#FFFFFF",
};

/** Night atlas for dark mode: forest-black land, deep teal water, brass and parchment lettering. */
export const NIGHT_COLORS: Palette = {
  land: "#141c18",
  landLow: "#121915",
  sea: "#0b1a21",
  lake: "#0f2129",
  waterLine: "#24434f",
  waterLabel: "#6f9aa8",
  wood: "#17261c",
  grass: "#18231b",
  park: "#1a2a1f",
  ice: "#26323a",
  iceLine: "#3a4c57",
  rock: "#1e2420",
  residential: "#1b231e",
  building: "#232c26",
  motorway: "#7d6440",
  motorwayCasing: "#3a2f1f",
  road: "#2a342e",
  roadCasing: "#19201c",
  rail: "#4d5850",
  border: "#7a8c74",
  borderHalo: "#202b24",
  canton: "#34433a",
  labelCountry: "#cdb889",
  labelCity: "#e6e2d4",
  labelTown: "#b2b8a8",
  labelPeak: "#a8957a",
  halo: "#0f1512",
};

/** Classic and Terrain have a night variant; Illustrated and Cartoon are artworks and keep their own colours. */
export function hasNightVariant(mode: MapMode): boolean {
  return mode === "classic" || mode === "terrain";
}

const F = {
  regular: ["Noto Sans Regular"],
  bold: ["Noto Sans Bold"],
  italic: ["Noto Sans Italic"],
};

const poly: ExpressionSpecification = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
const line: ExpressionSpecification = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
const name: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

export function buildAtlasStyle(provider: MapTileProvider, mode: MapMode, dark = false): StyleSpecification {
  const terrain = mode === "terrain";
  const illustrated = mode === "illustrated";
  const cartoon = mode === "cartoon";
  const night = dark && hasNightVariant(mode);
  const C = illustrated ? ILLUSTRATED_COLORS : cartoon ? CARTOON_COLORS : night ? NIGHT_COLORS : MAP_COLORS;

  const layers: LayerSpecification[] = [
    { id: "background", type: "background", paint: { "background-color": terrain ? C.landLow : C.land } },

    // Low-zoom shaded relief gives the continent texture before vector landcover appears.
    ...(provider.reliefTiles && !cartoon
      ? [
          {
            id: "relief-lowzoom",
            type: "raster",
            source: "relief",
            maxzoom: 8,
            paint: {
              "raster-opacity": [
                "interpolate",
                ["linear"],
                ["zoom"],
                3,
                terrain ? 0.55 : illustrated ? 0.82 : 0.32,
                6,
                terrain ? 0.4 : illustrated ? 0.6 : 0.2,
                8,
                0,
              ],
              "raster-saturation": night ? -0.6 : terrain ? -0.35 : illustrated ? 0 : -0.75,
              "raster-contrast": terrain ? 0.05 : illustrated ? 0 : -0.15,
              "raster-brightness-min": night ? 0 : terrain ? 0.12 : illustrated ? 0.08 : 0.28,
              "raster-brightness-max": night ? 0.32 : 1,
            },
          } satisfies LayerSpecification,
        ]
      : []),

    // Poster-style elevation colours: green lowlands, tan uplands, brown rock, white snow.
    ...(illustrated
      ? [
          {
            id: "elevation-tint",
            type: "color-relief",
            source: "dem",
            paint: {
              "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.12, 6, 0.3, 8, 0.6, 13, 0.4],
              "color-relief-color": [
                "interpolate",
                ["linear"],
                ["elevation"],
                0,
                "rgba(181,196,140,0)",
                150,
                "rgba(170,190,125,0.6)",
                600,
                "#B3C283",
                1100,
                "#D6CC98",
                1700,
                "#CDB083",
                2300,
                "#B8977A",
                2900,
                "#D9D3CC",
                3500,
                "#F4F4F1",
                4500,
                "#FFFFFF",
              ],
            },
          } satisfies LayerSpecification,
        ]
      : []),

    // Painted land for the cartoon map: green lowlands, yellow-green hills, tan uplands, white peaks.
    ...(cartoon
      ? [
          {
            id: "elevation-tint",
            type: "color-relief",
            source: "dem",
            paint: {
              "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.95, 8, 0.8, 12, 0.5, 15, 0.3],
              "color-relief-color": [
                "interpolate",
                ["linear"],
                ["elevation"],
                -50,
                "#D6EEA8",
                40,
                "#D2EBA3",
                200,
                "#C3E293",
                450,
                "#B2D785",
                750,
                "#A6CD7C",
                1050,
                "#BFCB81",
                1400,
                "#D7C892",
                1800,
                "#CDB28E",
                2300,
                "#BCA08A",
                2800,
                "#E4E0DC",
                3300,
                "#FFFFFF",
              ],
            },
          } satisfies LayerSpecification,
        ]
      : []),

    // Hypsometric tint (terrain mode only).
    ...(terrain
      ? [
          {
            id: "elevation-tint",
            type: "color-relief",
            source: "dem",
            paint: {
              "color-relief-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.35, 9, 0.55, 14, 0.3],
              "color-relief-color": night
                ? [
                    "interpolate",
                    ["linear"],
                    ["elevation"],
                    0,
                    "rgba(20,28,24,0)",
                    400,
                    "#18231c",
                    900,
                    "#1e2a20",
                    1500,
                    "#272b22",
                    2200,
                    "#302d26",
                    2800,
                    "#3a3a37",
                    3400,
                    "#4c5054",
                    4500,
                    "#646a70",
                  ]
                : [
                    "interpolate",
                    ["linear"],
                    ["elevation"],
                    0,
                    "rgba(238,236,222,0)",
                    400,
                    "#E9EBD9",
                    900,
                    "#DCE3C8",
                    1500,
                    "#D3D2B4",
                    2200,
                    "#CFC4A8",
                    2800,
                    "#D8D2C6",
                    3400,
                    "#ECECE8",
                    4500,
                    "#FFFFFF",
                  ],
            },
          } satisfies LayerSpecification,
        ]
      : []),

    {
      id: "landcover-grass",
      type: "fill",
      source: "omt",
      "source-layer": "landcover",
      filter: ["all", poly, ["==", ["get", "class"], "grass"]],
      paint: { "fill-color": C.grass, "fill-opacity": 0.6 },
    },
    {
      id: "landcover-wood",
      type: "fill",
      source: "omt",
      "source-layer": "landcover",
      filter: ["all", poly, ["==", ["get", "class"], "wood"]],
      paint: { "fill-color": C.wood, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.5, 12, terrain ? 0.6 : 0.85] },
    },
    {
      id: "landcover-rock",
      type: "fill",
      source: "omt",
      "source-layer": "landcover",
      filter: ["all", poly, ["==", ["get", "class"], "rock"]],
      paint: { "fill-color": C.rock, "fill-opacity": 0.7 },
    },
    ...(illustrated || cartoon
      ? ([
          {
            id: "landcover-sand",
            type: "fill",
            source: "omt",
            "source-layer": "landcover",
            filter: ["all", poly, ["==", ["get", "class"], "sand"]],
            paint: { "fill-color": cartoon ? "#F6E3A1" : "#EBD59C", "fill-opacity": 0.8 },
          },
          {
            id: "landcover-wetland",
            type: "fill",
            source: "omt",
            "source-layer": "landcover",
            filter: ["all", poly, ["==", ["get", "class"], "wetland"]],
            paint: { "fill-color": cartoon ? "#A9D6B4" : "#B5CBA8", "fill-opacity": 0.6 },
          },
        ] satisfies LayerSpecification[])
      : []),
    {
      id: "park",
      type: "fill",
      source: "omt",
      "source-layer": "park",
      filter: poly,
      minzoom: 7,
      paint: { "fill-color": C.park, "fill-opacity": 0.45 },
    },
    {
      id: "landuse-residential",
      type: "fill",
      source: "omt",
      "source-layer": "landuse",
      minzoom: 8,
      filter: ["all", poly, ["match", ["get", "class"], ["residential", "suburb", "neighbourhood"], true, false]],
      paint: { "fill-color": C.residential, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 13, 0.8] },
    },
    {
      id: "landcover-ice",
      type: "fill",
      source: "omt",
      "source-layer": "landcover",
      filter:
        illustrated || cartoon ? ["all", poly, ["==", ["get", "class"], "ice"]] : ["all", poly, ["==", ["get", "subclass"], "glacier"]],
      paint: { "fill-color": C.ice, "fill-opacity": 0.92, "fill-outline-color": C.iceLine },
    },

    // Hillshade: subtle in classic, pronounced in terrain, a soft painted shade on the (still flat) cartoon map.
    {
      id: "hillshade",
      type: "hillshade",
      source: "dem",
      minzoom: terrain || illustrated || cartoon ? 0 : 5,
      paint: {
        "hillshade-exaggeration": terrain
          ? 0.55
          : illustrated
            ? ["interpolate", ["linear"], ["zoom"], 3, 0.3, 10, 0.35, 14, 0.15]
            : cartoon
              ? ["interpolate", ["linear"], ["zoom"], 3, 0.22, 7, 0.2, 10, 0.12, 14, 0.06]
              : ["interpolate", ["linear"], ["zoom"], 5, 0.12, 10, 0.22, 14, 0.12],
        "hillshade-shadow-color": night ? "#030504" : terrain ? "#5B6550" : illustrated ? "#8A6440" : cartoon ? "#5F8A55" : "#7E8775",
        "hillshade-highlight-color": night ? "#3b4a3f" : illustrated ? "#FFF6DC" : cartoon ? "#FBFFF0" : "#FFFFFF",
        "hillshade-accent-color": night ? "#0a100c" : terrain ? "#6F7A62" : illustrated ? "#9C7A52" : cartoon ? "#7E9F63" : "#9AA28E",
        "hillshade-illumination-direction": 315,
      },
    },

    {
      id: "water",
      type: "fill",
      source: "omt",
      "source-layer": "water",
      filter: ["all", poly, ["!=", ["get", "brunnel"], "tunnel"]],
      paint: { "fill-color": ["match", ["get", "class"], ["lake", "river", "pond", "dock"], C.lake, C.sea] },
    },
    // Cartoon sea depth: bright shallows along the coasts, deeper blue offshore. Land (even below sea
    // level, as in the Netherlands or around the Caspian) stays clear, so only real sea floor is tinted.
    ...(cartoon
      ? [
          {
            id: "sea-depth",
            type: "color-relief",
            source: "dem",
            paint: {
              "color-relief-opacity": 1,
              "color-relief-color": [
                "interpolate",
                ["linear"],
                ["elevation"],
                -6000,
                "#2C86BC",
                -3500,
                "#3595C8",
                -1500,
                "#45A6D3",
                -400,
                "#5DB8DE",
                -150,
                "#76C6E6",
                -70,
                "#93D6EE",
                -45,
                "rgba(147,214,238,0)",
                0,
                "rgba(147,214,238,0)",
              ],
            },
          } satisfies LayerSpecification,
        ]
      : []),
    // Poster-style coastline: a pale glow in the sea and a fine ink line on the shore (white foam on the cartoon map).
    ...(illustrated || cartoon
      ? ([
          {
            id: "coast-glow",
            type: "line",
            source: "omt",
            "source-layer": "water",
            filter: ["all", poly, ["match", ["get", "class"], ["ocean", "sea", "bay"], true, false]],
            paint: {
              "line-color": cartoon ? "#FFFFFF" : "#4E8C8F",
              "line-width": ["interpolate", ["linear"], ["zoom"], 3, cartoon ? 4 : 5, 8, cartoon ? 10 : 12],
              "line-blur": ["interpolate", ["linear"], ["zoom"], 3, cartoon ? 2.5 : 4, 8, cartoon ? 6 : 9],
              "line-opacity": cartoon ? 0.75 : 0.55,
            },
          },
          {
            id: "coast-line",
            type: "line",
            source: "omt",
            "source-layer": "water",
            filter: ["all", poly, ["match", ["get", "class"], ["ocean", "sea", "bay"], true, false]],
            paint: {
              "line-color": cartoon ? "#3F9CC2" : "#E9D9B2",
              "line-width": ["interpolate", ["linear"], ["zoom"], 3, cartoon ? 1 : 0.6, 10, cartoon ? 1.8 : 1.2],
              "line-opacity": cartoon ? 0.9 : 0.8,
            },
          },
        ] satisfies LayerSpecification[])
      : []),
    {
      id: "water-edge",
      type: "line",
      source: "omt",
      "source-layer": "water",
      minzoom: 6,
      filter: ["all", poly, ["match", ["get", "class"], ["lake", "river"], true, false]],
      paint: { "line-color": C.waterLine, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.3, 12, 0.8], "line-opacity": 0.7 },
    },
    {
      id: "waterway",
      type: "line",
      source: "omt",
      "source-layer": "waterway",
      minzoom: 6,
      filter: ["all", line, ["!=", ["get", "brunnel"], "tunnel"]],
      paint: {
        "line-color": C.waterLine,
        "line-width": [
          "interpolate",
          ["exponential", 1.4],
          ["zoom"],
          6,
          ["match", ["get", "class"], "river", 0.6, 0.2],
          14,
          ["match", ["get", "class"], "river", 3, 1],
        ],
        "line-opacity": 0.85,
      },
    },

    {
      id: "building",
      type: "fill",
      source: "omt",
      "source-layer": "building",
      minzoom: 14,
      paint: { "fill-color": C.building, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 0.7] },
    },

    // Transport — deliberately understated.
    {
      id: "road-minor",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: cartoon ? 13 : 12,
      filter: ["all", line, ["match", ["get", "class"], ["minor", "service", "track"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.road, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 12, 0.6, 17, 7] },
    },
    {
      id: "road-major-casing",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 8,
      filter: ["all", line, ["match", ["get", "class"], ["trunk", "primary", "secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.roadCasing, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 8, 1.2, 17, 14] },
    },
    {
      id: "road-major",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 8,
      filter: ["all", line, ["match", ["get", "class"], ["trunk", "primary", "secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.road, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 8, 0.6, 17, 11] },
    },
    {
      id: "road-motorway",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: cartoon ? 8 : 5,
      filter: ["all", line, ["==", ["get", "class"], "motorway"], ["!=", ["get", "brunnel"], "tunnel"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": C.motorway,
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.45, 9, 0.9],
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5, 0.4, 10, 1.6, 17, 12],
      },
    },
    {
      id: "rail",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: illustrated ? 5 : cartoon ? 9 : 7,
      filter: ["all", line, ["==", ["get", "class"], "rail"], ["!", ["has", "service"]], ["!=", ["get", "brunnel"], "tunnel"]],
      paint: {
        "line-color": C.rail,
        "line-opacity": illustrated
          ? ["interpolate", ["linear"], ["zoom"], 5, 0.45, 9, 0.85]
          : ["interpolate", ["linear"], ["zoom"], 7, 0.35, 11, 0.8],
        "line-width": illustrated
          ? ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 1.1, 14, 1.8]
          : ["interpolate", ["linear"], ["zoom"], 7, 0.4, 14, 1.4],
      },
    },
    {
      id: "rail-hatch",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 11,
      filter: ["all", line, ["==", ["get", "class"], "rail"], ["!", ["has", "service"]], ["!=", ["get", "brunnel"], "tunnel"]],
      paint: { "line-color": C.rail, "line-dasharray": [0.2, 3], "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 6] },
    },
    {
      id: "aerialway",
      type: "line",
      source: "omt",
      "source-layer": "transportation",
      minzoom: 11,
      filter: ["all", line, ["==", ["get", "class"], "aerialway"]],
      paint: { "line-color": night ? "#6b6356" : "#8C8072", "line-width": 0.8, "line-dasharray": [4, 2] },
    },

    // Borders.
    {
      id: "boundary-canton",
      type: "line",
      source: "omt",
      "source-layer": "boundary",
      minzoom: 6.5,
      filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": C.canton, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.4, 12, 1], "line-dasharray": [3, 2] },
    },
    {
      id: "boundary-country-halo",
      type: "line",
      source: "omt",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
      layout: { "line-join": "round" },
      paint: { "line-color": C.borderHalo, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 3, 8, 7, 12, 10], "line-opacity": 0.75 },
    },
    {
      id: "boundary-country",
      type: "line",
      source: "omt",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
      layout: { "line-join": "round" },
      paint: {
        "line-color": C.border,
        "line-width": cartoon
          ? ["interpolate", ["linear"], ["zoom"], 3, 1.1, 8, 2, 12, 2.6]
          : ["interpolate", ["linear"], ["zoom"], 3, 0.6, 8, 1.2, 12, 1.6],
      },
    },

    // Labels.
    {
      id: "label-water-line",
      type: "symbol",
      source: "omt",
      "source-layer": "waterway",
      minzoom: 11,
      filter: ["all", line, ["==", ["get", "class"], "river"]],
      layout: { "symbol-placement": "line", "text-field": name, "text-font": F.italic, "text-size": 11, "text-letter-spacing": 0.1 },
      paint: { "text-color": illustrated ? "#2D6870" : C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1 },
    },
    {
      id: "label-water",
      type: "symbol",
      source: "omt",
      "source-layer": "water_name",
      minzoom: 3,
      filter: ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false],
      layout: {
        "text-field": name,
        "text-font": F.italic,
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 8, 11, 12, 13],
        "text-letter-spacing": 0.12,
        "text-max-width": 6,
      },
      paint: {
        "text-color": C.waterLabel,
        "text-halo-color": illustrated
          ? "rgba(33,93,102,0.8)"
          : cartoon
            ? "rgba(255,255,255,0.7)"
            : night
              ? "rgba(11,26,33,0.8)"
              : "rgba(213,228,233,0.8)",
        "text-halo-width": 1,
      },
    },
    {
      id: "label-water-curved",
      type: "symbol",
      source: "omt",
      "source-layer": "water_name",
      filter: line,
      layout: { "symbol-placement": "line", "text-field": name, "text-font": F.italic, "text-size": 11, "text-letter-spacing": 0.15 },
      paint: { "text-color": C.waterLabel },
    },
    {
      id: "label-peak",
      type: "symbol",
      source: "omt",
      "source-layer": "mountain_peak",
      minzoom: 10,
      filter: ["all", ["has", "name"], ["<=", ["get", "rank"], ["step", ["zoom"], 3, 12, 8, 14, 25]]],
      layout: {
        "text-field": ["format", name, {}, "\n", {}, ["concat", ["to-string", ["get", "ele"]], " m"], { "font-scale": 0.85 }],
        "text-font": F.italic,
        "text-size": 10.5,
        "text-line-height": 1.1,
        "text-anchor": "top",
        "text-offset": [0, 0.4],
      },
      paint: { "text-color": C.labelPeak, "text-halo-color": C.halo, "text-halo-width": 1.2 },
    },
    {
      id: "label-peak-dot",
      type: "circle",
      source: "omt",
      "source-layer": "mountain_peak",
      minzoom: 10,
      filter: ["all", ["has", "name"], ["<=", ["get", "rank"], ["step", ["zoom"], 3, 12, 8, 14, 25]]],
      paint: { "circle-radius": 2, "circle-color": C.labelPeak, "circle-stroke-color": C.halo, "circle-stroke-width": 1 },
    },
    {
      id: "label-village",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      minzoom: 11,
      filter: ["match", ["get", "class"], ["village", "hamlet", "suburb"], true, false],
      layout: {
        "text-field": name,
        "text-font": F.regular,
        "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 13],
        "text-max-width": 8,
      },
      paint: { "text-color": C.labelTown, "text-halo-color": C.halo, "text-halo-width": 1.4 },
    },
    {
      id: "label-town",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      minzoom: 8,
      filter: ["==", ["get", "class"], "town"],
      layout: {
        "text-field": name,
        "text-font": F.regular,
        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10, 14, 14],
        "text-max-width": 8,
      },
      paint: { "text-color": C.labelTown, "text-halo-color": C.halo, "text-halo-width": 1.4 },
    },
    {
      id: "label-city",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      minzoom: 4,
      filter: ["all", ["==", ["get", "class"], "city"], ["<=", ["get", "rank"], ["step", ["zoom"], 4, 6, 8, 8, 16]]],
      layout: {
        "text-field": name,
        "text-font": cartoon ? F.bold : F.regular,
        "text-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          ["match", ["get", "capital"], 2, 11.5, 10.5],
          10,
          ["match", ["get", "capital"], 2, 16, 14],
        ],
        "text-max-width": 8,
        "text-letter-spacing": 0.02,
      },
      paint: { "text-color": C.labelCity, "text-halo-color": C.halo, "text-halo-width": cartoon ? 2 : 1.5 },
    },
    {
      id: "label-country",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      maxzoom: 9,
      filter: ["==", ["get", "class"], "country"],
      layout: {
        "text-field": ["upcase", name],
        "text-font": F.bold,
        "text-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          3,
          ["step", ["get", "rank"], cartoon ? 12.5 : 11, 3, cartoon ? 10.5 : 9.5],
          7,
          cartoon ? 17 : 15,
        ],
        "text-letter-spacing": illustrated ? 0.38 : cartoon ? 0.22 : 0.28,
        "text-max-width": 7,
        "text-transform": "uppercase",
        "text-anchor": landmarkTextAnchor,
        "text-offset": [0, 0.2],
        "icon-image": landmarkIcon,
        "icon-anchor": "bottom",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 2.5, 0.66, 4, 0.86, 6, 1.05],
        "icon-optional": true,
        "icon-padding": 4,
      },
      paint: {
        "text-color": C.labelCountry,
        "text-halo-color": illustrated
          ? "rgba(241,226,191,0.9)"
          : cartoon
            ? "#FFFFFF"
            : night
              ? "rgba(15,21,18,0.85)"
              : "rgba(243,240,229,0.85)",
        "text-halo-width": cartoon ? 2.2 : 1.5,
        "text-opacity": ["interpolate", ["linear"], ["zoom"], 7.5, 1, 9, 0],
      },
    },
  ];

  const sources: StyleSpecification["sources"] = {
    omt: { type: "vector", url: provider.vectorUrl, attribution: provider.attribution },
    dem: provider.dem.url
      ? { type: "raster-dem", url: provider.dem.url, encoding: provider.dem.encoding, tileSize: provider.dem.tileSize }
      : {
          type: "raster-dem",
          tiles: provider.dem.tiles,
          encoding: provider.dem.encoding,
          maxzoom: provider.dem.maxzoom,
          tileSize: provider.dem.tileSize,
        },
  };
  // A separate DEM source for 3D terrain avoids hillshade/terrain resolution conflicts.
  sources.demTerrain = { ...(sources.dem as object) } as StyleSpecification["sources"][string];
  if (provider.reliefTiles) {
    sources.relief = { type: "raster", tiles: provider.reliefTiles, tileSize: 256, maxzoom: 6 };
  }

  return {
    version: 8,
    name: `ATLAS ${mode}${night ? " night" : ""}`,
    glyphs: provider.glyphs,
    sources,
    layers,
    sky: terrain
      ? {
          "sky-color": night ? "#0a1320" : "#DCE9ED",
          "horizon-color": night ? "#1c2a2c" : "#F3F0E5",
          "fog-color": night ? "#141c18" : "#F3F0E5",
          "sky-horizon-blend": 0.6,
          "horizon-fog-blend": 0.8,
          "fog-ground-blend": 0.85,
        }
      : undefined,
  };
}
