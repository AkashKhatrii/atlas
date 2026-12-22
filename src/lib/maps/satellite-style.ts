import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import { publicEnv } from "@/config/env";
import { getMapProvider } from "@/lib/providers/maps";

const name: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
const fonts = ["Noto Sans Regular"] as [string];
const fontsBold = ["Noto Sans Bold"] as [string];

/**
 * Satellite imagery plus road / place labels for Visit virtually.
 * Labels use the same OpenMapTiles provider as the main map (MapTiler or OpenFreeMap).
 */
export function buildSatelliteStyle(): StyleSpecification {
  const key = publicEnv.maptilerKey;
  const provider = getMapProvider();
  const attribution = key
    ? '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>'
    : `Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics · ${provider.attribution}`;

  return {
    version: 8,
    glyphs: provider.glyphs,
    sources: {
      satellite: key
        ? {
            type: "raster",
            tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${key}`],
            tileSize: 512,
            attribution,
          }
        : {
            type: "raster",
            tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
            tileSize: 256,
            attribution,
          },
      omt: {
        type: "vector",
        url: provider.vectorUrl,
      },
    },
    layers: [
      { id: "satellite", type: "raster", source: "satellite", minzoom: 0, maxzoom: 22 },
      {
        id: "road-casing",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: 12,
        filter: ["all", ["!=", ["get", "class"], "rail"], ["!=", ["get", "class"], "transit"]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "rgba(0,0,0,0.35)",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 2.5, ["secondary", "tertiary"], 1.8, 1.1],
            16,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 7, ["secondary", "tertiary"], 5, 3],
          ],
        },
      },
      {
        id: "road-fill",
        type: "line",
        source: "omt",
        "source-layer": "transportation",
        minzoom: 12,
        filter: ["all", ["!=", ["get", "class"], "rail"], ["!=", ["get", "class"], "transit"]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "rgba(255,255,255,0.72)",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 1.4, ["secondary", "tertiary"], 1, 0.6],
            16,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 5, ["secondary", "tertiary"], 3.5, 2],
          ],
        },
      },
      {
        id: "road-name",
        type: "symbol",
        source: "omt",
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": name,
          "text-font": fonts,
          "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10, 17, 13],
          "text-max-angle": 30,
          "text-letter-spacing": 0.02,
          "text-padding": 2,
        },
        paint: {
          "text-color": "#FFFFFF",
          "text-halo-color": "rgba(0,0,0,0.8)",
          "text-halo-width": 1.4,
        },
      },
      {
        id: "place-neighbourhood",
        type: "symbol",
        source: "omt",
        "source-layer": "place",
        minzoom: 13,
        filter: ["match", ["get", "class"], ["suburb", "neighbourhood", "quarter"], true, false],
        layout: {
          "text-field": name,
          "text-font": fonts,
          "text-size": ["interpolate", ["linear"], ["zoom"], 13, 11, 16, 14],
          "text-max-width": 8,
          "text-padding": 4,
        },
        paint: {
          "text-color": "#FFFFFF",
          "text-halo-color": "rgba(0,0,0,0.85)",
          "text-halo-width": 1.5,
        },
      },
      {
        id: "place-town",
        type: "symbol",
        source: "omt",
        "source-layer": "place",
        minzoom: 10,
        filter: ["match", ["get", "class"], ["city", "town", "village", "hamlet"], true, false],
        layout: {
          "text-field": name,
          "text-font": fontsBold,
          "text-size": ["interpolate", ["linear"], ["zoom"], 10, 12, 14, 16],
          "text-max-width": 8,
          "text-padding": 4,
        },
        paint: {
          "text-color": "#FFFFFF",
          "text-halo-color": "rgba(0,0,0,0.85)",
          "text-halo-width": 1.6,
        },
      },
    ],
  };
}
