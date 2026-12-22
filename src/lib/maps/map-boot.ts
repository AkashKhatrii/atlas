import type { MapMode } from "./style";

const MAP_MODES = new Set<MapMode>(["classic", "terrain", "illustrated", "cartoon", "globe"]);

export const MAP_BOOT_ATTR = "data-atlas-map";

/** Reads the saved map look without waiting for the store to finish hydrating. */
export function readPersistedMapMode(raw: string | null): MapMode {
  if (!raw) return "classic";
  try {
    const parsed = JSON.parse(raw) as { state?: { mapMode?: string } };
    const mode = parsed.state?.mapMode;
    return mode && MAP_MODES.has(mode as MapMode) ? (mode as MapMode) : "classic";
  } catch {
    return "classic";
  }
}

/** Saved map look used for the first Explore paint, before the store hydrates. */
export function mapBootMode(raw: string | null): MapMode {
  return readPersistedMapMode(raw);
}

/** Runs before first paint so a saved Globe preference does not flash the Classic map. */
export const MAP_BOOT_SCRIPT = `(function(){try{var raw=localStorage.getItem("atlas.map.v1");var mode="classic";if(raw){var parsed=JSON.parse(raw);var saved=parsed&&parsed.state&&parsed.state.mapMode;if(saved==="classic"||saved==="terrain"||saved==="illustrated"||saved==="cartoon"||saved==="globe")mode=saved;}document.documentElement.setAttribute("${MAP_BOOT_ATTR}",mode);}catch(e){}})();`;
