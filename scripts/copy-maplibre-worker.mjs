// MapLibre GL 6 runs its tile worker as a separate module file. Bundling it through webpack/Next
// fails ("Worker failed to load"), so we serve the prebuilt worker from /public and point MapLibre
// at it with setWorkerUrl() (see components/maps/MapCanvas.tsx). Runs on postinstall/predev/prebuild.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs");
const dest = join(root, "public/maplibre/maplibre-gl-worker.mjs");
if (!existsSync(src)) {
  console.warn("copy-maplibre-worker: maplibre-gl is not installed, skipping");
  process.exit(0);
}
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log("copy-maplibre-worker: copied to public/maplibre/");
