import { publicEnv } from "@/config/env";

/**
 * Map tile providers. Both serve the OpenMapTiles vector schema, so a single
 * ATLAS style works with either. MapTiler is preferred when a key is set;
 * OpenFreeMap is a keyless fallback suitable for development and demos.
 */
export interface MapTileProvider {
  id: "maptiler" | "openfreemap";
  name: string;
  vectorUrl: string;
  glyphs: string;
  /** Low-zoom shaded relief raster, if available. */
  reliefTiles?: string[];
  dem: { tiles?: string[]; url?: string; encoding: "mapbox" | "terrarium"; maxzoom: number; tileSize: number };
  attribution: string;
}

export function getMapProvider(): MapTileProvider {
  const key = publicEnv.maptilerKey;
  if (key) {
    return {
      id: "maptiler",
      name: "MapTiler",
      vectorUrl: `https://api.maptiler.com/tiles/v3-openmaptiles/tiles.json?key=${key}`,
      glyphs: `https://api.maptiler.com/fonts/{fontstack}/{range}.pbf?key=${key}`,
      dem: { url: `https://api.maptiler.com/tiles/terrain-rgb-v2/tiles.json?key=${key}`, encoding: "mapbox", maxzoom: 12, tileSize: 256 },
      attribution:
        '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
    };
  }
  return {
    id: "openfreemap",
    name: "OpenFreeMap",
    vectorUrl: "https://tiles.openfreemap.org/planet",
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    reliefTiles: ["https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png"],
    dem: {
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      maxzoom: 13,
      tileSize: 256,
    },
    attribution:
      '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · Terrain: Mapzen/AWS Terrain Tiles',
  };
}
