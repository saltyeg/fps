import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DecorationAssetKind } from "./decoration-plan";

export type PlacementHeight = "low" | "mid" | "above-eye" | "high";

export type PlacementTarget =
  | Readonly<{ kind: "zones"; zoneIds: readonly string[] }>
  | Readonly<{ kind: "site-review"; siteIds: readonly string[] }>;

export type PlacementBriefZone = Readonly<{
  id: string;
  centerMeters: readonly [number, number, number];
  sourceIds: readonly string[];
  assignPatches: boolean;
  eligiblePatchZoneIds: readonly string[];
}>;

export type PlacementExclusion = Readonly<{
  id: string;
  centerMeters: readonly [number, number, number];
  radiusMeters: number;
}>;

export type PlacementIntent = Readonly<{
  id: string;
  assetId: string;
  target: PlacementTarget;
  preferredHeight: PlacementHeight;
  sizeMeters?: readonly [number, number];
  minimumWallWidthMeters?: number;
  requiredWallPatchId?: string;
  candidateCount: number;
  allowQuietSpawn: boolean;
  allowRopeExclusion: boolean;
  rationale: string;
}>;

export type DecorationAssetGap = Readonly<{
  id: string;
  kind: DecorationAssetKind;
  targetZoneIds: readonly string[];
  count: number;
  nominalSizeMeters: readonly [number, number];
  minimumWallWidthMeters?: number;
  requiredWallPatchIds?: readonly string[];
  preferredHeight: PlacementHeight;
  brief: string;
}>;

export type PlacementBriefs = Readonly<{
  schemaVersion: 1;
  mapName: string;
  stage: "placement-review";
  densityRules: Readonly<{
    quietSpawnRadiusMeters: number;
    ropeExclusionPaddingMeters: number;
    minimumRepeatSpacingMeters: number;
    decorationClusterSpacingMeters: readonly [number, number];
    aimBandMetersAboveFloor: readonly [number, number];
    siteReviewRingMeters: readonly [number, number];
    surfaceEdgeClearanceMeters: number;
  }>;
  baselineRules: Readonly<{
    routeBiasThresholdMeters: number;
    quietZoneContrast: number;
    standardContrast: number;
  }>;
  zones: readonly PlacementBriefZone[];
  exclusions: readonly PlacementExclusion[];
  intents: readonly PlacementIntent[];
  assetGaps: readonly DecorationAssetGap[];
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const string = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value;
};

const positive = (value: unknown, field: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${field} must be a positive number`);
  }
  return value;
};

const positiveInteger = (value: unknown, field: string): number => {
  const result = positive(value, field);
  if (!Number.isInteger(result)) throw new Error(`${field} must be an integer`);
  return result;
};

const positivePair = (value: unknown, field: string): readonly [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error(`${field} must contain two numbers`);
  }
  return [positive(value[0], `${field}[0]`), positive(value[1], `${field}[1]`)];
};

const finiteTriple = (value: unknown, field: string): readonly [number, number, number] => {
  if (
    !Array.isArray(value)
    || value.length !== 3
    || value.some((part) => typeof part !== "number" || !Number.isFinite(part))
  ) throw new Error(`${field} must contain three finite numbers`);
  return [value[0] as number, value[1] as number, value[2] as number];
};

const strings = (value: unknown, field: string): readonly string[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${field} must contain at least one identifier`);
  }
  return value.map((item, index) => string(item, `${field}[${index}]`));
};

const boolean = (value: unknown, field: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${field} must be a boolean`);
  return value;
};

const placementTarget = (value: unknown, field: string): PlacementTarget => {
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  if (value.kind === "zones") {
    return { kind: "zones", zoneIds: strings(value.zoneIds, `${field}.zoneIds`) };
  }
  if (value.kind === "site-review") {
    return { kind: "site-review", siteIds: strings(value.siteIds, `${field}.siteIds`) };
  }
  throw new Error(`${field}.kind must be zones or site-review`);
};

const placementIntent = (value: unknown, index: number): PlacementIntent => {
  const field = `intents[${index}]`;
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  if (!(["low", "mid", "above-eye", "high"] as const).includes(
    value.preferredHeight as PlacementHeight,
  )) throw new Error(`${field}.preferredHeight is invalid`);
  const sizeMeters = value.sizeMeters === undefined
    ? undefined
    : positivePair(value.sizeMeters, `${field}.sizeMeters`);
  const minimumWallWidthMeters = value.minimumWallWidthMeters === undefined
    ? undefined
    : positive(value.minimumWallWidthMeters, `${field}.minimumWallWidthMeters`);
  const requiredWallPatchId = value.requiredWallPatchId === undefined
    ? undefined
    : string(value.requiredWallPatchId, `${field}.requiredWallPatchId`);
  return {
    id: string(value.id, `${field}.id`),
    assetId: string(value.assetId, `${field}.assetId`),
    target: placementTarget(value.target, `${field}.target`),
    preferredHeight: value.preferredHeight as PlacementHeight,
    ...(sizeMeters ? { sizeMeters } : {}),
    ...(minimumWallWidthMeters ? { minimumWallWidthMeters } : {}),
    ...(requiredWallPatchId ? { requiredWallPatchId } : {}),
    candidateCount: positiveInteger(value.candidateCount, `${field}.candidateCount`),
    allowQuietSpawn: boolean(value.allowQuietSpawn, `${field}.allowQuietSpawn`),
    allowRopeExclusion: boolean(value.allowRopeExclusion, `${field}.allowRopeExclusion`),
    rationale: string(value.rationale, `${field}.rationale`),
  };
};

const placementZone = (value: unknown, index: number): PlacementBriefZone => {
  const field = `zones[${index}]`;
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  return {
    id: string(value.id, `${field}.id`),
    centerMeters: finiteTriple(value.centerMeters, `${field}.centerMeters`),
    sourceIds: strings(value.sourceIds, `${field}.sourceIds`),
    assignPatches: value.assignPatches === undefined
      ? true
      : boolean(value.assignPatches, `${field}.assignPatches`),
    eligiblePatchZoneIds: value.eligiblePatchZoneIds === undefined
      ? []
      : strings(value.eligiblePatchZoneIds, `${field}.eligiblePatchZoneIds`),
  };
};

const placementExclusion = (value: unknown, index: number): PlacementExclusion => {
  const field = `exclusions[${index}]`;
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  return {
    id: string(value.id, `${field}.id`),
    centerMeters: finiteTriple(value.centerMeters, `${field}.centerMeters`),
    radiusMeters: positive(value.radiusMeters, `${field}.radiusMeters`),
  };
};

const assetGap = (value: unknown, index: number): DecorationAssetGap => {
  const field = `assetGaps[${index}]`;
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  if (!(["mural", "signage", "weathering-mask", "surface-detail"] as const).includes(
    value.kind as DecorationAssetKind,
  )) throw new Error(`${field}.kind is invalid`);
  if (!(["low", "mid", "above-eye", "high"] as const).includes(
    value.preferredHeight as PlacementHeight,
  )) throw new Error(`${field}.preferredHeight is invalid`);
  const minimumWallWidthMeters = value.minimumWallWidthMeters === undefined
    ? undefined
    : positive(value.minimumWallWidthMeters, `${field}.minimumWallWidthMeters`);
  const count = positiveInteger(value.count, `${field}.count`);
  const requiredWallPatchIds = value.requiredWallPatchIds === undefined
    ? undefined
    : strings(value.requiredWallPatchIds, `${field}.requiredWallPatchIds`);
  if (requiredWallPatchIds && requiredWallPatchIds.length !== count) {
    throw new Error(`${field}.requiredWallPatchIds must match count`);
  }
  return {
    id: string(value.id, `${field}.id`),
    kind: value.kind as DecorationAssetKind,
    targetZoneIds: strings(value.targetZoneIds, `${field}.targetZoneIds`),
    count,
    nominalSizeMeters: positivePair(value.nominalSizeMeters, `${field}.nominalSizeMeters`),
    ...(minimumWallWidthMeters ? { minimumWallWidthMeters } : {}),
    ...(requiredWallPatchIds ? { requiredWallPatchIds } : {}),
    preferredHeight: value.preferredHeight as PlacementHeight,
    brief: string(value.brief, `${field}.brief`),
  };
};

export const parsePlacementBriefs = (value: unknown): PlacementBriefs => {
  if (!isRecord(value)) throw new Error("Placement briefs must be an object");
  if (value.schemaVersion !== 1) throw new Error("Placement briefs schemaVersion must be 1");
  const mapName = string(value.mapName, "mapName");
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(mapName)) {
    throw new Error("Placement briefs mapName must be a lowercase map identifier");
  }
  if (value.stage !== "placement-review") {
    throw new Error("Placement briefs stage must be placement-review");
  }
  if (!isRecord(value.densityRules)) throw new Error("densityRules must be an object");
  if (!isRecord(value.baselineRules)) throw new Error("baselineRules must be an object");
  if (!Array.isArray(value.zones)) throw new Error("zones must be an array");
  if (!Array.isArray(value.exclusions)) throw new Error("exclusions must be an array");
  if (!Array.isArray(value.intents)) throw new Error("intents must be an array");
  if (!Array.isArray(value.assetGaps)) throw new Error("assetGaps must be an array");
  const intents = value.intents.map(placementIntent);
  const zones = value.zones.map(placementZone);
  const zoneIds = new Set<string>();
  for (const zone of zones) {
    if (zoneIds.has(zone.id)) throw new Error(`Placement zone ids must be unique: ${zone.id}`);
    zoneIds.add(zone.id);
  }
  const intentIds = new Set<string>();
  for (const intent of intents) {
    if (intentIds.has(intent.id)) throw new Error(`Placement intent ids must be unique: ${intent.id}`);
    intentIds.add(intent.id);
  }
  const exclusions = value.exclusions.map(placementExclusion);
  const exclusionIds = new Set<string>();
  for (const exclusion of exclusions) {
    if (exclusionIds.has(exclusion.id)) {
      throw new Error(`Placement exclusion ids must be unique: ${exclusion.id}`);
    }
    exclusionIds.add(exclusion.id);
  }
  const assetGaps = value.assetGaps.map(assetGap);
  const gapIds = new Set<string>();
  for (const gap of assetGaps) {
    if (gapIds.has(gap.id)) throw new Error(`Asset gap ids must be unique: ${gap.id}`);
    gapIds.add(gap.id);
  }
  return {
    schemaVersion: 1,
    mapName,
    stage: "placement-review",
    densityRules: {
      quietSpawnRadiusMeters: positive(
        value.densityRules.quietSpawnRadiusMeters,
        "densityRules.quietSpawnRadiusMeters",
      ),
      ropeExclusionPaddingMeters: positive(
        value.densityRules.ropeExclusionPaddingMeters,
        "densityRules.ropeExclusionPaddingMeters",
      ),
      minimumRepeatSpacingMeters: positive(
        value.densityRules.minimumRepeatSpacingMeters,
        "densityRules.minimumRepeatSpacingMeters",
      ),
      decorationClusterSpacingMeters: positivePair(
        value.densityRules.decorationClusterSpacingMeters,
        "densityRules.decorationClusterSpacingMeters",
      ),
      aimBandMetersAboveFloor: positivePair(
        value.densityRules.aimBandMetersAboveFloor,
        "densityRules.aimBandMetersAboveFloor",
      ),
      siteReviewRingMeters: positivePair(
        value.densityRules.siteReviewRingMeters,
        "densityRules.siteReviewRingMeters",
      ),
      surfaceEdgeClearanceMeters: positive(
        value.densityRules.surfaceEdgeClearanceMeters,
        "densityRules.surfaceEdgeClearanceMeters",
      ),
    },
    baselineRules: {
      routeBiasThresholdMeters: positive(
        value.baselineRules.routeBiasThresholdMeters,
        "baselineRules.routeBiasThresholdMeters",
      ),
      quietZoneContrast: positive(
        value.baselineRules.quietZoneContrast,
        "baselineRules.quietZoneContrast",
      ),
      standardContrast: positive(
        value.baselineRules.standardContrast,
        "baselineRules.standardContrast",
      ),
    },
    zones,
    exclusions,
    intents,
    assetGaps,
  };
};

export const loadPlacementBriefs = async (mapDirectory: string): Promise<PlacementBriefs> =>
  parsePlacementBriefs(JSON.parse(await readFile(
    join(mapDirectory, "decoration", "placement-briefs.json"),
    "utf8",
  )));
