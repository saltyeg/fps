import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { meshBounds } from "./geometry";
import { writeGlb } from "./glb";
import { writeCollisionHeightfield } from "./heightfield";
import { import3mf } from "./import-3mf";
import { importStl } from "./import-stl";
import { importStep } from "./import-step";
import { writeNavMesh } from "./nav";
import type { BuildMapOptions, ImportedMap, MapMetadata } from "./types";
import { validateGlb, type GlbSummary } from "./validate";
import {
  DEFAULT_MOVEMENT_CONFIG,
  createEmptyMapAuthoring,
  parseMapAuthoring,
  type MapAuthoring,
} from "@fps/shared";

export type BuildResult = Readonly<{
  outputDirectory: string;
  visual: GlbSummary;
  collision: GlbSummary;
  metadata: MapMetadata;
}>;

const importSource = async (path: string, scale: number): Promise<ImportedMap> => {
  const extension = extname(path).toLowerCase();
  if (extension === ".step" || extension === ".stp") return importStep(path, scale);
  if (extension === ".3mf") return import3mf(path, scale);
  if (extension === ".stl") return importStl(path, scale);
  throw new Error(`Unsupported map source ${extension}; expected .step, .stp, .3mf, or .stl`);
};

const safeMapName = (name: string): string => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error("Map name must contain only lowercase letters, digits, and hyphens");
  }
  return name;
};

export const buildMap = async (options: BuildMapOptions): Promise<BuildResult> => {
  if (!Number.isFinite(options.scale) || options.scale <= 0) {
    throw new Error("Additional scale must be a positive finite number");
  }
  const inputPath = resolve(options.inputPath);
  const sourceBytes = await readFile(inputPath);
  const source = await importSource(inputPath, options.scale);
  const translation: readonly [number, number, number] =
    options.translationMeters ?? [0, 0, 0];
  if (translation.some((value) => !Number.isFinite(value))) {
    throw new Error("Translation must contain three finite meter values");
  }
  const imported: ImportedMap = {
    ...source,
    meshes: source.meshes.map((mesh) => {
      const positions = Float32Array.from(mesh.positions);
      for (let index = 0; index < positions.length; index += 3) {
        positions[index] = (positions[index] ?? 0) + translation[0];
        positions[index + 1] = (positions[index + 1] ?? 0) + translation[1];
        positions[index + 2] = (positions[index + 2] ?? 0) + translation[2];
      }
      return { ...mesh, positions };
    }),
  };
  const bounds = meshBounds(imported.meshes);
  const dimensions = bounds.max.map((value, axis) => value - (bounds.min[axis] ?? 0));
  const largestDimension = Math.max(...dimensions);
  const standingCapsuleHeightMeters = DEFAULT_MOVEMENT_CONFIG.standingCapsuleHeightMeters;
  const capsuleRadiusMeters = DEFAULT_MOVEMENT_CONFIG.capsuleRadiusMeters;
  const mapHeightInCapsules = (dimensions[1] ?? 0) / standingCapsuleHeightMeters;
  const largestDimensionInCapsules = largestDimension / standingCapsuleHeightMeters;
  const dimensionsFitPlayerScale =
    mapHeightInCapsules >= 1 &&
    mapHeightInCapsules <= 100 &&
    largestDimensionInCapsules >= 5 &&
    largestDimensionInCapsules <= 500;
  // CAD/print meshes do not encode which feature is a doorway or human-scale
  // cover. A build is only declared plausible after both capsule-relative
  // bounds checks and an explicit calibration note from the map author.
  const plausible = dimensionsFitPlayerScale && Boolean(options.scaleCalibration?.trim());
  const warning = plausible
    ? undefined
    : `Map is ${mapHeightInCapsules.toFixed(1)} capsules high and ${largestDimensionInCapsules.toFixed(1)} capsules across; provide --scale-calibration after checking a doorway or cover against the 1.8 m capsule.`;
  const outputDirectory = resolve(options.outputRoot, safeMapName(options.mapName));
  await mkdir(outputDirectory, { recursive: true });
  const authoringPath = join(outputDirectory, "authoring.json");
  const persistedAuthoring = await readFile(authoringPath, "utf8")
    .then((contents) => parseMapAuthoring(JSON.parse(contents)))
    .catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return createEmptyMapAuthoring(options.mapName);
      }
      throw error;
    });
  if (persistedAuthoring.mapName !== options.mapName) {
    throw new Error(
      `Authoring metadata is for ${persistedAuthoring.mapName}, not ${options.mapName}`,
    );
  }
  const authoring: MapAuthoring = parseMapAuthoring({
    ...(options.authoring ?? persistedAuthoring),
    mapName: options.mapName,
    ...(options.spawnPoints ? { spawnPoints: options.spawnPoints } : {}),
  });
  const visualPath = join(outputDirectory, "visual.glb");
  const collisionPath = join(outputDirectory, "collision.glb");
  await writeGlb(visualPath, imported.meshes, "visual");
  await writeGlb(collisionPath, imported.meshes, "collision");
  await writeCollisionHeightfield(join(outputDirectory, "collision.bin"), imported.meshes);
  await writeNavMesh(join(outputDirectory, "nav.bin"), imported.meshes);

  const vertexCount = imported.meshes.reduce(
    (sum, mesh) => sum + mesh.positions.length / 3,
    0,
  );
  const triangleCount = imported.meshes.reduce(
    (sum, mesh) => sum + mesh.indices.length / 3,
    0,
  );
  const metadata: MapMetadata = {
    schemaVersion: 2,
    mapName: options.mapName,
    coordinateSystem: "right-handed-y-up",
    linearUnit: "meter",
    source: {
      file: basename(inputPath),
      kind: imported.sourceKind,
      sha256: createHash("sha256").update(sourceBytes).digest("hex"),
      declaredUnit: imported.sourceUnit,
      sourceToMeters: imported.sourceToMeters,
      additionalScale: options.scale,
      translationMeters: translation,
    },
    geometry: {
      meshCount: imported.meshes.length,
      vertexCount,
      triangleCount,
      bounds,
    },
    playerScaleReference: {
      standingCapsuleHeightMeters,
      capsuleRadiusMeters,
      mapHeightInCapsules,
      largestDimensionInCapsules,
      plausible,
      ...(options.scaleCalibration
        ? { calibration: options.scaleCalibration }
        : {}),
      ...(warning ? { warning } : {}),
    },
    spawnPoints: authoring.spawnPoints,
    bombSites: authoring.bombSites,
    ropes: authoring.ropes,
    artifacts: {
      visual: "visual.glb",
      collision: "collision.glb",
      deterministicCollision: "collision.bin",
      lightmap: null,
      navmesh: "nav.bin",
    },
  };
  await writeFile(authoringPath, `${JSON.stringify(authoring, null, 2)}\n`);
  await writeFile(join(outputDirectory, "meta.json"), `${JSON.stringify(metadata, null, 2)}\n`);

  const [visual, collision] = await Promise.all([
    validateGlb(visualPath),
    validateGlb(collisionPath),
  ]);
  if (visual.triangleCount !== collision.triangleCount) {
    throw new Error("Visual and collision artifacts disagree on triangle count");
  }
  return { outputDirectory, visual, collision, metadata };
};
