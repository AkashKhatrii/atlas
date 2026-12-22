import { setWorkerUrl } from "maplibre-gl";
import pkg from "maplibre-gl/package.json";

let configured = false;

/** Points MapLibre at the worker copied by scripts/copy-maplibre-worker.mjs. */
export function configureMapLibreWorker() {
  if (configured) return;
  setWorkerUrl(`${window.location.origin}/vendor/maplibre/${pkg.version}/maplibre-gl-worker.mjs`);
  configured = true;
}
