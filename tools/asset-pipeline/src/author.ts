import { access, copyFile, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { NodeIO, getBounds } from "@gltf-transform/core";
import { parseMapAuthoring } from "@fps/shared";
import {
  measureLightmapContinuity,
  MAX_LIGHTMAP_UV_AREA,
  MIN_LIGHTMAP_UV_AREA,
  MIN_LIGHTMAP_UV_CONTINUITY,
} from "./lightmap-continuity";
import { mergeLightmapMetadata } from "./lightmap-metadata";

const run = (command: string, args: readonly string[]): Promise<void> =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...args], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} exited with code ${code ?? "unknown"}`));
    });
  });

const args = process.argv.slice(2);
const mapIndex = args.indexOf("--map-dir");
const mapValue = mapIndex >= 0 ? args[mapIndex + 1] : undefined;
if (!mapValue) {
  throw new Error(
    "Usage: pnpm author:map -- --map-dir maps/<name> [--resolution 4096] [--samples 1024]",
  );
}
const positiveIntegerOption = (name: string, fallback: number): number => {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : fallback;
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
};
const resolution = positiveIntegerOption("--resolution", 4096);
const samples = positiveIntegerOption("--samples", 1024);
const marginPixels = positiveIntegerOption("--margin", 16);
const mapDirectory = resolve(process.env.INIT_CWD ?? process.cwd(), mapValue);

const blender = process.env.BLENDER_PATH ?? await (async () => {
  const macAppBinary = "/Applications/Blender.app/Contents/MacOS/Blender";
  try {
    await access(macAppBinary);
    return macAppBinary;
  } catch {
    return "blender";
  }
})();
const toktx = process.env.TOKTX_PATH ?? await (async () => {
  const userLocalBinary = join(
    homedir(),
    ".local",
    "share",
    "ktx-4.4.2",
    "bin",
    "toktx",
  );
  try {
    await access(userLocalBinary);
    return userLocalBinary;
  } catch {
    return "toktx";
  }
})();

const visual = join(mapDirectory, "visual.glb");
await access(visual);
const preLightmap = join(mapDirectory, "visual.pre-lightmap.glb");
const source = await access(preLightmap).then(() => preLightmap).catch(() => visual);
const temporaryGlb = join(mapDirectory, "visual.authored.glb");
const lightmapPng = join(mapDirectory, "lightmap.png");
const lightmapKtx2 = join(mapDirectory, "lightmap.ktx2");
const temporaryLightmapKtx2 = join(mapDirectory, "lightmap.authored.ktx2");
const metadataPath = join(mapDirectory, "meta.json");
const metadata = JSON.parse(await readFile(metadataPath, "utf8")) as {
  geometry: {
    triangleCount: number;
    bounds: {
      min: readonly [number, number, number];
      max: readonly [number, number, number];
    };
  };
  artifacts: { lightmap: string | null };
  lightmapBake?: {
    quality: string;
    resolution: number;
    samples: number;
    marginPixels: number;
    encoder: string;
  };
};
const script = join(dirname(fileURLToPath(import.meta.url)), "../blender/author_map.py");
await run(blender, [
  "--background",
  "--python-exit-code",
  "1",
  "--python",
  script,
  "--",
  source,
  temporaryGlb,
  lightmapPng,
  String(resolution),
  String(samples),
  String(marginPixels),
]);
await run(toktx, [
  "--t2",
  "--encode",
  "uastc",
  "--uastc_quality",
  "3",
  "--zcmp",
  "18",
  "--genmipmap",
  temporaryLightmapKtx2,
  lightmapPng,
]);
const authored = await new NodeIO().read(temporaryGlb);
const primitives = authored.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
if (primitives.length === 0 || primitives.some((primitive) => !primitive.getAttribute("TEXCOORD_1"))) {
  throw new Error("Authored GLB is missing the required TEXCOORD_1 lightmap UV set");
}
const authoredTriangleCount = primitives.reduce(
  (sum, primitive) => sum + (primitive.getIndices()?.getCount() ?? 0) / 3,
  0,
);
if (authoredTriangleCount !== metadata.geometry.triangleCount) {
  throw new Error(
    `Blender changed the map's triangle count from ${metadata.geometry.triangleCount} to ${authoredTriangleCount}`,
  );
}
const lightmapContinuity = measureLightmapContinuity(authored);
if (lightmapContinuity.continuity < MIN_LIGHTMAP_UV_CONTINUITY) {
  throw new Error(
    `Lightmap UV continuity ${lightmapContinuity.continuity.toFixed(3)} is below ${MIN_LIGHTMAP_UV_CONTINUITY.toFixed(3)}`,
  );
}
if (
  lightmapContinuity.uvTriangleArea < MIN_LIGHTMAP_UV_AREA
  || lightmapContinuity.uvTriangleArea > MAX_LIGHTMAP_UV_AREA
) {
  throw new Error(
    `Lightmap UV triangle area ${lightmapContinuity.uvTriangleArea.toFixed(3)} is outside ${MIN_LIGHTMAP_UV_AREA.toFixed(3)}–${MAX_LIGHTMAP_UV_AREA.toFixed(3)}`,
  );
}
const authoredScene = authored.getRoot().listScenes()[0];
if (!authoredScene) throw new Error("Authored GLB contains no scene");
const authoredBounds = getBounds(authoredScene);
for (const edge of ["min", "max"] as const) {
  for (let axis = 0; axis < 3; axis += 1) {
    if (Math.abs(authoredBounds[edge][axis]! - metadata.geometry.bounds[edge][axis]!) > 0.001) {
      throw new Error(`Blender changed the map's ${edge}[${axis}] world-space bound`);
    }
  }
}
const ktxMagic = new Uint8Array(await readFile(temporaryLightmapKtx2)).subarray(0, 12);
const expectedKtxMagic = Uint8Array.from([
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
]);
if (!ktxMagic.every((value, index) => value === expectedKtxMagic[index])) {
  throw new Error("toktx did not produce a valid KTX2 header");
}
if (source === visual) await copyFile(visual, preLightmap);
await rename(temporaryGlb, visual);
await rename(temporaryLightmapKtx2, lightmapKtx2);
await rm(lightmapPng);
const latestMetadata = JSON.parse(await readFile(metadataPath, "utf8")) as typeof metadata & {
  spawnPoints: unknown;
  bombSites: unknown;
  artApproval?: unknown;
};
const latestAuthoring = parseMapAuthoring(
  JSON.parse(await readFile(join(mapDirectory, "authoring.json"), "utf8")),
);
const finalMetadata = mergeLightmapMetadata(latestMetadata, latestAuthoring, {
  quality: "high",
  resolution,
  samples,
  marginPixels,
  encoder: "uastc-quality-3-zstd-18",
});
await writeFile(metadataPath, `${JSON.stringify(finalMetadata, null, 2)}\n`);
