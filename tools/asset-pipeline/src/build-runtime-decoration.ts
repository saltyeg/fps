import { resolve, join } from "node:path";
import {
  buildRuntimeDecorationManifest,
  loadRuntimeDecorationManifestInputs,
  writeRuntimeDecorationManifest,
} from "./runtime-decoration-manifest";

const args = process.argv.slice(2);
const mapIndex = args.indexOf("--map-dir");
const mapValue = mapIndex >= 0 ? args[mapIndex + 1] : undefined;
if (!mapValue) {
  throw new Error(
    "Usage: pnpm build:decoration-runtime -- --map-dir maps/<name>",
  );
}

const mapDirectory = resolve(process.env.INIT_CWD ?? process.cwd(), mapValue);
const inputs = await loadRuntimeDecorationManifestInputs(mapDirectory);
const manifest = buildRuntimeDecorationManifest(
  inputs.assetPlan,
  inputs.candidatePlan,
  inputs.placementAnalysis,
);
const outputPath = join(mapDirectory, "decoration-runtime.json");
await writeRuntimeDecorationManifest(outputPath, manifest);
process.stdout.write(`${JSON.stringify({
  mapDirectory,
  output: "decoration-runtime.json",
  placementCount: manifest.placements.length,
}, null, 2)}\n`);
