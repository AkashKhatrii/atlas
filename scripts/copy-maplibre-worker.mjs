// MapLibre GL v6 loads its tile worker as a separate ES module. Bundlers don't
// emit it automatically, so we serve a versioned copy from /public.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, "node_modules/maplibre-gl/package.json"), "utf8"));
const outDir = path.join(root, "public/vendor/maplibre", pkg.version);
mkdirSync(outDir, { recursive: true });
copyFileSync(path.join(root, "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs"), path.join(outDir, "maplibre-gl-worker.mjs"));
console.log(`maplibre worker → public/vendor/maplibre/${pkg.version}/`);
