import { NodeIO } from "@gltf-transform/core";
import {
  measureLightmapContinuity,
  MAX_LIGHTMAP_UV_AREA,
  MIN_LIGHTMAP_UV_AREA,
  MIN_LIGHTMAP_UV_CONTINUITY,
} from "./lightmap-continuity";

const input = process.argv[2];
if (!input) throw new Error("Usage: tsx src/check-lightmap-continuity.ts <visual.glb>");

const document = await new NodeIO().read(input);
const result = measureLightmapContinuity(document);
console.log(JSON.stringify(result, null, 2));
if (result.continuity < MIN_LIGHTMAP_UV_CONTINUITY) {
  throw new Error(
    `Lightmap UV continuity ${result.continuity.toFixed(3)} is below ${MIN_LIGHTMAP_UV_CONTINUITY.toFixed(3)}`,
  );
}
if (result.uvTriangleArea < MIN_LIGHTMAP_UV_AREA || result.uvTriangleArea > MAX_LIGHTMAP_UV_AREA) {
  throw new Error(
    `Lightmap UV triangle area ${result.uvTriangleArea.toFixed(3)} is outside ${MIN_LIGHTMAP_UV_AREA.toFixed(3)}–${MAX_LIGHTMAP_UV_AREA.toFixed(3)}`,
  );
}
