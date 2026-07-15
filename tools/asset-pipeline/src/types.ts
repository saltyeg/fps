export type Rgb = readonly [number, number, number];

export type MeshChunk = Readonly<{
  name: string;
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
  color?: Rgb;
}>;

export type Bounds = Readonly<{
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}>;

export type SourceKind = "step" | "3mf" | "stl";

export type ImportedMap = Readonly<{
  sourceKind: SourceKind;
  sourceUnit: string;
  sourceToMeters: number;
  meshes: readonly MeshChunk[];
}>;

export type BuildMapOptions = Readonly<{
  inputPath: string;
  mapName: string;
  outputRoot: string;
  scale: number;
  scaleCalibration?: string;
  translationMeters?: readonly [number, number, number];
  spawnPoints?: readonly MapSpawnPoint[];
  authoring?: MapAuthoring;
}>;

export type MapMetadata = Readonly<{
  schemaVersion: 2;
  mapName: string;
  coordinateSystem: "right-handed-y-up";
  linearUnit: "meter";
  source: {
    file: string;
    kind: SourceKind;
    sha256: string;
    declaredUnit: string;
    sourceToMeters: number;
    additionalScale: number;
    translationMeters: readonly [number, number, number];
  };
  geometry: {
    meshCount: number;
    vertexCount: number;
    triangleCount: number;
    bounds: Bounds;
  };
  playerScaleReference: {
    standingCapsuleHeightMeters: number;
    capsuleRadiusMeters: number;
    mapHeightInCapsules: number;
    largestDimensionInCapsules: number;
    plausible: boolean;
    calibration?: string;
    warning?: string;
  };
  spawnPoints: readonly MapSpawnPoint[];
  bombSites: MapAuthoring["bombSites"];
  ropes: MapAuthoring["ropes"];
  artifacts: {
    visual: "visual.glb";
    collision: "collision.glb";
    deterministicCollision: "collision.bin";
    lightmap: null;
    navmesh: "nav.bin";
  };
}>;
import type { MapAuthoring, MapSpawnPoint } from "@fps/shared";
