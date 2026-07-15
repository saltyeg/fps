import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type {
  DecorationApproval,
  DecorationAssetKind,
} from "./decoration-plan";

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
type DecorationBlendMode = "alpha" | "multiply" | "opaque";
type DecorationColorSpace = "srgb" | "linear";

export type RuntimeDecorationSourceAsset = Readonly<{
  id: string;
  kind: DecorationAssetKind;
  file: string;
  approval: DecorationApproval;
  blendMode: DecorationBlendMode;
  colorSpace: DecorationColorSpace;
}>;

export type RuntimeDecorationAssetPlanInput = Readonly<{
  mapName: string;
  assets: readonly RuntimeDecorationSourceAsset[];
}>;

export type RuntimeDecorationCandidateInput = Readonly<{
  wallPatchId: string;
  worldCenterMeters: Vec3;
  sizeMeters: Vec2;
}>;

export type RuntimeDecorationFutureAsset = Readonly<{
  assetId: string;
  file: string;
  kind: DecorationAssetKind;
  blendMode: DecorationBlendMode;
  colorSpace: DecorationColorSpace;
}>;

export type RuntimeDecorationCandidatePlanInput = Readonly<{
  mapName: string;
  intents: readonly Readonly<{
    id: string;
    assetId: string;
    selectedCandidate: RuntimeDecorationCandidateInput | null;
  }>[];
  assetGapIntents?: readonly Readonly<{
    id: string;
    assetGapId?: string;
    selectedCandidate: RuntimeDecorationCandidateInput | null;
    futureAsset?: RuntimeDecorationFutureAsset;
  }>[];
}>;

export type RuntimeDecorationPlacementAnalysisInput = Readonly<{
  mapName: string;
  patches: readonly Readonly<{
    id: string;
    gameplayFacingNormal: Vec3;
    horizontalAxis: Vec3;
    verticalAxis: Vec3;
  }>[];
}>;

export type RuntimeDecorationPlacement = Readonly<{
  id: string;
  assetId: string;
  file: string;
  kind: DecorationAssetKind;
  blendMode: DecorationBlendMode;
  colorSpace: DecorationColorSpace;
  worldCenterMeters: Vec3;
  sizeMeters: Vec2;
  gameplayFacingNormal: Vec3;
  horizontalAxis: Vec3;
  verticalAxis: Vec3;
  opacity: number;
}>;

export type RuntimeDecorationManifest = Readonly<{
  schemaVersion: 1;
  mapName: string;
  coordinateSystem: "right-handed-y-up";
  linearUnit: "meter";
  placements: readonly RuntimeDecorationPlacement[];
}>;

export const RUNTIME_DECORATION_OPACITY_BY_KIND: Readonly<
  Record<DecorationAssetKind, number>
> = {
  mural: 1,
  signage: 1,
  "weathering-mask": 0.35,
  "surface-detail": 0.78,
};

const ASSET_KINDS = [
  "mural",
  "signage",
  "weathering-mask",
  "surface-detail",
] as const satisfies readonly DecorationAssetKind[];
const APPROVALS = ["pending", "approved", "rejected"] as const;
const BLEND_MODES = ["alpha", "multiply", "opaque"] as const;
const COLOR_SPACES = ["srgb", "linear"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && values.includes(value as T);

function assertPair(value: unknown, label: string): asserts value is Vec2 {
  if (
    !Array.isArray(value)
    || value.length !== 2
    || value.some((part) => typeof part !== "number" || !Number.isFinite(part) || part <= 0)
  ) throw new Error(`${label} must be a positive finite pair`);
}

function assertVector(value: unknown, label: string): asserts value is Vec3 {
  if (
    !Array.isArray(value)
    || value.length !== 3
    || value.some((part) => typeof part !== "number" || !Number.isFinite(part))
  ) throw new Error(`${label} must be a finite three-dimensional vector`);
}

function assertSafeAssetFile(value: unknown, label: string): asserts value is string {
  if (
    !isNonEmptyString(value)
    || isAbsolute(value)
    || value.startsWith("\\")
    || value.split(/[\\/]/u).includes("..")
  ) throw new Error(`${label} must stay inside the map directory`);
}

function assertAssetFields(
  asset: unknown,
  label: string,
  includeApproval: boolean,
): void {
  if (!isRecord(asset) || !isNonEmptyString(asset.id ?? asset.assetId)) {
    throw new Error(`${label} must have an id`);
  }
  const id = String(asset.id ?? asset.assetId);
  if (!isOneOf(asset.kind, ASSET_KINDS)) {
    throw new Error(`${label} ${id} has an invalid kind`);
  }
  if (!isOneOf(asset.blendMode, BLEND_MODES)) {
    throw new Error(`${label} ${id} has an invalid blend mode`);
  }
  if (!isOneOf(asset.colorSpace, COLOR_SPACES)) {
    throw new Error(`${label} ${id} has an invalid color space`);
  }
  assertSafeAssetFile(asset.file, `${label} ${id} file`);
  if (includeApproval && !isOneOf(asset.approval, APPROVALS)) {
    throw new Error(`${label} ${id} has an invalid approval state`);
  }
}

function assertCandidate(
  candidate: unknown,
  placementId: string,
): asserts candidate is RuntimeDecorationCandidateInput {
  if (!isRecord(candidate) || !isNonEmptyString(candidate.wallPatchId)) {
    throw new Error(`Runtime decoration ${placementId} has a malformed selected candidate`);
  }
  assertVector(candidate.worldCenterMeters, `Runtime decoration ${placementId} world center`);
  assertPair(candidate.sizeMeters, `Runtime decoration ${placementId} size`);
}

function assertMapName(value: unknown, label: string): asserts value is string {
  if (!isNonEmptyString(value)) throw new Error(`${label} must identify a map`);
}

export const buildRuntimeDecorationManifest = (
  assetPlan: RuntimeDecorationAssetPlanInput,
  candidatePlan: RuntimeDecorationCandidatePlanInput,
  placementAnalysis: RuntimeDecorationPlacementAnalysisInput,
): RuntimeDecorationManifest => {
  assertMapName(assetPlan?.mapName, "Runtime decoration asset plan");
  assertMapName(candidatePlan?.mapName, "Runtime decoration candidate plan");
  assertMapName(placementAnalysis?.mapName, "Runtime decoration placement analysis");
  if (
    assetPlan.mapName !== candidatePlan.mapName
    || assetPlan.mapName !== placementAnalysis.mapName
  ) {
    throw new Error(
      `Runtime decoration inputs must target one map: ${assetPlan.mapName}, ${candidatePlan.mapName}, ${placementAnalysis.mapName}`,
    );
  }
  if (!Array.isArray(assetPlan.assets)) {
    throw new Error("Runtime decoration asset plan must contain assets");
  }
  if (!Array.isArray(candidatePlan.intents)) {
    throw new Error("Runtime decoration candidate plan must contain intents");
  }
  if (!Array.isArray(placementAnalysis.patches)) {
    throw new Error("Runtime decoration placement analysis must contain patches");
  }

  const assetsById = new Map<string, RuntimeDecorationSourceAsset>();
  for (const asset of assetPlan.assets) {
    assertAssetFields(asset, "Runtime decoration asset", true);
    if (assetsById.has(asset.id)) {
      throw new Error(`Runtime decoration asset ids must be unique: ${asset.id}`);
    }
    assetsById.set(asset.id, asset);
  }

  const patchesById = new Map<string, RuntimeDecorationPlacementAnalysisInput["patches"][number]>();
  for (const patch of placementAnalysis.patches) {
    if (!isNonEmptyString(patch?.id)) {
      throw new Error("Runtime decoration wall patches must have ids");
    }
    if (patchesById.has(patch.id)) {
      throw new Error(`Runtime decoration wall patch ids must be unique: ${patch.id}`);
    }
    assertVector(patch.gameplayFacingNormal, `Runtime decoration wall patch ${patch.id} normal`);
    assertVector(patch.horizontalAxis, `Runtime decoration wall patch ${patch.id} horizontal axis`);
    assertVector(patch.verticalAxis, `Runtime decoration wall patch ${patch.id} vertical axis`);
    patchesById.set(patch.id, patch);
  }

  const placements: RuntimeDecorationPlacement[] = [];
  const placementIds = new Set<string>();
  const addPlacement = (
    id: string,
    asset: RuntimeDecorationSourceAsset | RuntimeDecorationFutureAsset,
    candidate: RuntimeDecorationCandidateInput,
  ): void => {
    if (placementIds.has(id)) {
      throw new Error(`Runtime decoration placement ids must be unique: ${id}`);
    }
    const patch = patchesById.get(candidate.wallPatchId);
    if (!patch) {
      throw new Error(
        `Runtime decoration ${id} references missing wall patch ${candidate.wallPatchId}`,
      );
    }
    placementIds.add(id);
    const assetId = "assetId" in asset ? asset.assetId : asset.id;
    placements.push({
      id,
      assetId,
      file: asset.file,
      kind: asset.kind,
      blendMode: asset.blendMode,
      colorSpace: asset.colorSpace,
      worldCenterMeters: candidate.worldCenterMeters,
      sizeMeters: candidate.sizeMeters,
      gameplayFacingNormal: patch.gameplayFacingNormal,
      horizontalAxis: patch.horizontalAxis,
      verticalAxis: patch.verticalAxis,
      opacity: RUNTIME_DECORATION_OPACITY_BY_KIND[asset.kind],
    });
  };

  for (const intent of candidatePlan.intents) {
    if (!isNonEmptyString(intent?.id) || !isNonEmptyString(intent.assetId)) {
      throw new Error("Runtime decoration placement intent is malformed");
    }
    if (intent.selectedCandidate === null) continue;
    assertCandidate(intent.selectedCandidate, intent.id);
    const asset = assetsById.get(intent.assetId);
    if (!asset) {
      throw new Error(`Runtime decoration ${intent.id} references missing asset ${intent.assetId}`);
    }
    if (asset.approval !== "approved") continue;
    addPlacement(intent.id, asset, intent.selectedCandidate);
  }

  const gapIntents = candidatePlan.assetGapIntents ?? [];
  if (!Array.isArray(gapIntents)) {
    throw new Error("Runtime decoration asset gap intents must be an array");
  }
  for (const intent of gapIntents) {
    if (!isNonEmptyString(intent?.id)) {
      throw new Error("Runtime decoration asset gap intent is malformed");
    }
    if (intent.selectedCandidate === null) continue;
    assertCandidate(intent.selectedCandidate, intent.id);
    if (intent.futureAsset !== undefined) {
      assertAssetFields(intent.futureAsset, "Runtime decoration future asset", false);
      addPlacement(intent.id, intent.futureAsset, intent.selectedCandidate);
      continue;
    }
    if (!isNonEmptyString(intent.assetGapId)) continue;
    const cataloguedAsset = assetsById.get(intent.assetGapId);
    if (cataloguedAsset?.approval === "approved") {
      addPlacement(intent.id, cataloguedAsset, intent.selectedCandidate);
    }
  }

  return {
    schemaVersion: 1,
    mapName: assetPlan.mapName,
    coordinateSystem: "right-handed-y-up",
    linearUnit: "meter",
    placements,
  };
};

export type RuntimeDecorationManifestInputs = Readonly<{
  assetPlan: RuntimeDecorationAssetPlanInput;
  candidatePlan: RuntimeDecorationCandidatePlanInput;
  placementAnalysis: RuntimeDecorationPlacementAnalysisInput;
}>;

const readJson = async (file: string): Promise<unknown> =>
  JSON.parse(await readFile(file, "utf8")) as unknown;

export const loadRuntimeDecorationManifestInputs = async (
  mapDirectory: string,
): Promise<RuntimeDecorationManifestInputs> => {
  const [assetPlan, candidatePlan, placementAnalysis] = await Promise.all([
    readJson(join(mapDirectory, "decoration-plan.json")),
    readJson(join(mapDirectory, "decoration", "candidate-plan.json")),
    readJson(join(mapDirectory, "decoration", "placement-analysis.json")),
  ]);
  if (!isRecord(assetPlan) || !isRecord(candidatePlan) || !isRecord(placementAnalysis)) {
    throw new Error("Runtime decoration planning files must contain JSON objects");
  }
  return {
    assetPlan: assetPlan as RuntimeDecorationAssetPlanInput,
    candidatePlan: candidatePlan as RuntimeDecorationCandidatePlanInput,
    placementAnalysis: placementAnalysis as RuntimeDecorationPlacementAnalysisInput,
  };
};

export const writeRuntimeDecorationManifest = async (
  outputPath: string,
  manifest: RuntimeDecorationManifest,
): Promise<void> => {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
};
