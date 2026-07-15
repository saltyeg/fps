import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

export type DecorationApproval = "pending" | "approved" | "rejected";
export type DecorationPlanStage = "asset-review" | "placement-review" | "approved";
export type DecorationAssetKind =
  | "mural"
  | "signage"
  | "weathering-mask"
  | "surface-detail";

export type DecorationAsset = Readonly<{
  id: string;
  kind: DecorationAssetKind;
  file: string;
  authoredBy: "llm-image" | "llm-vector";
  approval: DecorationApproval;
  colorSpace: "srgb" | "linear";
  blendMode: "alpha" | "multiply" | "opaque";
  nominalSizeMeters: readonly [number, number];
  placementGuidance: string;
}>;

export type DecorationPlacement = Readonly<{
  id: string;
  assetId: string;
  wallPatchId: string;
  centerMeters: readonly [number, number];
  sizeMeters: readonly [number, number];
  rotationDegrees: number;
  depthOffsetMeters: number;
}>;

export type DecorationPlan = Readonly<{
  schemaVersion: 1;
  mapName: string;
  stage: DecorationPlanStage;
  artDirection: Readonly<{
    name: string;
    intent: string;
    palette: Readonly<{
      concrete: string;
      charcoal: string;
      coral: string;
      teal: string;
      bone: string;
    }>;
  }>;
  assets: readonly DecorationAsset[];
  placements: readonly DecorationPlacement[];
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  typeof value === "string" && options.includes(value as T);

const isPositivePair = (value: unknown): value is readonly [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((part) => typeof part === "number" && Number.isFinite(part) && part > 0);

const isFinitePair = (value: unknown): value is readonly [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((part) => typeof part === "number" && Number.isFinite(part));

const assertPalette = (value: unknown): void => {
  if (!isRecord(value)) throw new Error("Decoration art direction must contain a palette");
  for (const color of ["concrete", "charcoal", "coral", "teal", "bone"] as const) {
    if (typeof value[color] !== "string" || !/^#[0-9a-f]{6}$/iu.test(value[color])) {
      throw new Error(`Decoration palette color ${color} must be a six-digit hex color`);
    }
  }
};

export const parseDecorationPlan = (value: unknown): DecorationPlan => {
  if (!isRecord(value)) throw new Error("Decoration plan must be an object");
  if (value.schemaVersion !== 1) throw new Error("Decoration plan schemaVersion must be 1");
  if (!isNonEmptyString(value.mapName) || !/^[a-z0-9][a-z0-9-]*$/u.test(value.mapName)) {
    throw new Error("Decoration plan mapName must be a lowercase map identifier");
  }
  if (!isOneOf(value.stage, ["asset-review", "placement-review", "approved"] as const)) {
    throw new Error("Decoration plan has an invalid stage");
  }
  if (
    !isRecord(value.artDirection) ||
    !isNonEmptyString(value.artDirection.name) ||
    !isNonEmptyString(value.artDirection.intent)
  ) {
    throw new Error("Decoration plan must describe its art direction");
  }
  assertPalette(value.artDirection.palette);
  if (!Array.isArray(value.assets)) throw new Error("Decoration plan must contain an assets array");
  if (!Array.isArray(value.placements)) {
    throw new Error("Decoration plan must contain a placements array");
  }
  const assetIds = new Set<string>();
  const unapprovedAssetIds: string[] = [];
  for (const asset of value.assets) {
    if (!isRecord(asset) || typeof asset.id !== "string" || typeof asset.file !== "string") {
      throw new Error("Every decoration asset must have a string id and file");
    }
    if (
      asset.file.startsWith("/") ||
      asset.file.startsWith("\\") ||
      asset.file.split(/[\\/]/u).includes("..")
    ) {
      throw new Error(`Decoration asset ${asset.id} must stay inside the map directory`);
    }
    if (assetIds.has(asset.id)) {
      throw new Error(`Decoration asset ids must be unique: ${asset.id}`);
    }
    assetIds.add(asset.id);
    if (!isOneOf(asset.kind, ["mural", "signage", "weathering-mask", "surface-detail"] as const)) {
      throw new Error(`Decoration asset ${asset.id} has an invalid kind`);
    }
    if (!isOneOf(asset.authoredBy, ["llm-image", "llm-vector"] as const)) {
      throw new Error(`Decoration asset ${asset.id} has an invalid authoring source`);
    }
    if (!isOneOf(asset.approval, ["pending", "approved", "rejected"] as const)) {
      throw new Error(`Decoration asset ${asset.id} has an invalid approval state`);
    }
    if (!isOneOf(asset.colorSpace, ["srgb", "linear"] as const)) {
      throw new Error(`Decoration asset ${asset.id} has an invalid color space`);
    }
    if (!isOneOf(asset.blendMode, ["alpha", "multiply", "opaque"] as const)) {
      throw new Error(`Decoration asset ${asset.id} has an invalid blend mode`);
    }
    if (!isPositivePair(asset.nominalSizeMeters)) {
      throw new Error(`Decoration asset ${asset.id} must have a positive nominal size`);
    }
    if (!isNonEmptyString(asset.placementGuidance)) {
      throw new Error(`Decoration asset ${asset.id} must include placement guidance`);
    }
    if (asset.approval !== "approved") unapprovedAssetIds.push(asset.id);
  }
  const placementIds = new Set<string>();
  for (const placement of value.placements) {
    if (
      !isRecord(placement) ||
      !isNonEmptyString(placement.id) ||
      !isNonEmptyString(placement.assetId) ||
      !isNonEmptyString(placement.wallPatchId) ||
      !isFinitePair(placement.centerMeters) ||
      !isPositivePair(placement.sizeMeters) ||
      typeof placement.rotationDegrees !== "number" ||
      !Number.isFinite(placement.rotationDegrees) ||
      typeof placement.depthOffsetMeters !== "number" ||
      !Number.isFinite(placement.depthOffsetMeters) ||
      placement.depthOffsetMeters <= 0
    ) {
      throw new Error("Decoration placement is malformed");
    }
    if (placementIds.has(placement.id)) {
      throw new Error(`Decoration placement ids must be unique: ${placement.id}`);
    }
    if (!assetIds.has(placement.assetId)) {
      throw new Error(
        `Decoration placement ${placement.id} references unknown asset ${placement.assetId}`,
      );
    }
    placementIds.add(placement.id);
  }
  if (value.stage === "asset-review" && value.placements.length > 0) {
    throw new Error("Decoration placements must remain empty during asset review");
  }
  if (value.stage !== "asset-review" && unapprovedAssetIds.length > 0) {
    throw new Error(
      `All decoration assets must be approved before placement review: ${unapprovedAssetIds.join(
        ", ",
      )}`,
    );
  }
  return value as DecorationPlan;
};

export const loadDecorationPlan = async (mapDirectory: string): Promise<DecorationPlan> => {
  const contents = await readFile(join(mapDirectory, "decoration-plan.json"), "utf8");
  const plan = parseDecorationPlan(JSON.parse(contents));
  for (const asset of plan.assets) {
    await access(join(mapDirectory, asset.file)).catch(() => {
      throw new Error(`Decoration asset ${asset.id} is missing: ${asset.file}`);
    });
  }
  return plan;
};
