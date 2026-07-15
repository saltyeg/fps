import { loadDecorationPlan, type DecorationAssetKind } from "./decoration-plan";
import {
  planBaselineWallTreatments,
  type BaselineWallTreatment,
} from "./decoration-baseline-plan";
import {
  analyzeDecorationPlacement,
  type DecorationPlacementAnalysis,
  type PlacementWallPatch,
} from "./decoration-placement-analysis";
import {
  loadPlacementBriefs,
  type PlacementBriefs,
  type PlacementHeight,
  type PlacementIntent,
} from "./placement-briefs";

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];

export type DecorationCandidate = Readonly<{
  wallPatchId: string;
  zoneId: string;
  wallWidthMeters: number;
  localCenterMeters: Vec2;
  worldCenterMeters: Vec3;
  sizeMeters: readonly [number, number];
  heightAboveFloorIntervalMeters: readonly [number, number];
  score: number;
  quietSpawnZone: boolean;
  ropeExclusionIds: readonly string[];
  siteReviewIds: readonly string[];
  routeDistancesMeters: Readonly<Record<string, number>>;
}>;

export type PlannedPlacementIntent = PlacementIntent & Readonly<{
  clusterId: string;
  candidates: readonly DecorationCandidate[];
  selectedCandidate: DecorationCandidate | null;
}>;

export type PlannedAssetGapIntent = Readonly<{
  id: string;
  assetGapId: string;
  kind: DecorationAssetKind;
  targetZoneId: string;
  clusterId: string;
  sizeMeters: readonly [number, number];
  preferredHeight: PlacementHeight;
  minimumWallWidthMeters?: number;
  requiredWallPatchId?: string;
  rationale: string;
  candidates: readonly DecorationCandidate[];
  selectedCandidate: DecorationCandidate | null;
}>;

export type DecorationZoneAccentCoverage = Readonly<{
  zoneId: string;
  wallPatchCount: number;
  selectedPlacementCount: number;
  maximumPlanarDistanceToPlacementMeters: number | null;
}>;

export type DecorationCandidatePlan = Readonly<{
  schemaVersion: 1;
  mapName: string;
  stage: "placement-review";
  coordinateSystem: "right-handed-y-up";
  linearUnit: "meter";
  wallSourceSha256: string;
  collisionHeightfieldSourceSha256: string;
  authoringSourceSha256: string;
  navigationSourceSha256: string | null;
  densityRules: PlacementBriefs["densityRules"];
  baselineRules: PlacementBriefs["baselineRules"];
  analysisPolicy: DecorationPlacementAnalysis["policy"];
  zones: PlacementBriefs["zones"];
  exclusions: PlacementBriefs["exclusions"];
  summary: Readonly<{
    approvedSourceAssetCount: number;
    approvedAssetPlacementCount: number;
    plannedNewAssetCount: number;
    totalPlannedPlacementCount: number;
    targetUniqueAssetCount: number;
    gameplayFacingWallPatchCount: number;
    baselineTreatedWallPatchCount: number;
    attackerAuthoredPlacementCount: number;
    navigationRouteCount: number;
    navPathAssignedWallPatchCount: number;
  }>;
  baselineWallTreatments: readonly BaselineWallTreatment[];
  accentCoverageByZone: readonly DecorationZoneAccentCoverage[];
  intents: readonly PlannedPlacementIntent[];
  assetGapIntents: readonly PlannedAssetGapIntent[];
  assetGaps: PlacementBriefs["assetGaps"];
}>;

type CandidateContext = Readonly<{
  analysis: DecorationPlacementAnalysis;
  densityRules: PlacementBriefs["densityRules"];
  intent: PlacementIntent;
  assetSize: readonly [number, number];
}>;

const rounded = (value: number): number => {
  const result = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(result, -0) ? 0 : result;
};

const worldCenter = (patch: PlacementWallPatch, localCenter: Vec2): Vec3 => [
  rounded(
    patch.originMeters[0]
      + patch.horizontalAxis[0] * localCenter[0]
      + patch.verticalAxis[0] * localCenter[1]
      + patch.gameplayFacingNormal[0] * 0.01,
  ),
  rounded(
    patch.originMeters[1]
      + patch.horizontalAxis[1] * localCenter[0]
      + patch.verticalAxis[1] * localCenter[1]
      + patch.gameplayFacingNormal[1] * 0.01,
  ),
  rounded(
    patch.originMeters[2]
      + patch.horizontalAxis[2] * localCenter[0]
      + patch.verticalAxis[2] * localCenter[1]
      + patch.gameplayFacingNormal[2] * 0.01,
  ),
];

const preferredCenterAboveFloor = (
  height: PlacementHeight,
  assetHeight: number,
  aimBand: readonly [number, number],
  clearance: number,
): number => {
  if (height === "low") {
    return Math.max(assetHeight / 2 + clearance, aimBand[0] - clearance - assetHeight / 2);
  }
  const firstClearCenter = aimBand[1] + clearance + assetHeight / 2;
  if (height === "mid") return firstClearCenter;
  if (height === "above-eye") return firstClearCenter + 0.3;
  return firstClearCenter + 1;
};

const occupancyGrid = (patch: PlacementWallPatch): Uint8Array => {
  const grid = new Uint8Array(patch.occupancy.columns * patch.occupancy.rows);
  for (const [row, start, length] of patch.occupancy.filledCellRuns) {
    grid.fill(1, row * patch.occupancy.columns + start, row * patch.occupancy.columns + start + length);
  }
  return grid;
};

const integralImage = (
  grid: Uint8Array,
  columns: number,
  rows: number,
): Uint32Array => {
  const stride = columns + 1;
  const integral = new Uint32Array((columns + 1) * (rows + 1));
  for (let row = 0; row < rows; row += 1) {
    let rowSum = 0;
    for (let column = 0; column < columns; column += 1) {
      rowSum += grid[row * columns + column] ?? 0;
      integral[(row + 1) * stride + column + 1] =
        (integral[row * stride + column + 1] ?? 0) + rowSum;
    }
  }
  return integral;
};

const rectangleSum = (
  integral: Uint32Array,
  columns: number,
  startColumn: number,
  startRow: number,
  width: number,
  height: number,
): number => {
  const stride = columns + 1;
  const endColumn = startColumn + width;
  const endRow = startRow + height;
  return (integral[endRow * stride + endColumn] ?? 0)
    - (integral[startRow * stride + endColumn] ?? 0)
    - (integral[endRow * stride + startColumn] ?? 0)
    + (integral[startRow * stride + startColumn] ?? 0);
};

const bestSlot = (
  patch: PlacementWallPatch,
  assetSize: readonly [number, number],
  preferredHeight: PlacementHeight,
  densityRules: PlacementBriefs["densityRules"],
): Readonly<{ center: Vec2; slotScore: number }> | undefined => {
  const margin = densityRules.surfaceEdgeClearanceMeters;
  const cellSize = patch.occupancy.cellSizeMeters;
  const requiredColumns = Math.ceil((assetSize[0] + margin * 2) / cellSize);
  const requiredRows = Math.ceil((assetSize[1] + margin * 2) / cellSize);
  if (
    requiredColumns > patch.occupancy.columns
    || requiredRows > patch.occupancy.rows
  ) return undefined;
  const grid = occupancyGrid(patch);
  const integral = integralImage(grid, patch.occupancy.columns, patch.occupancy.rows);
  const requiredCells = requiredColumns * requiredRows;
  const floorLocal = Math.abs(patch.verticalAxis[1]) <= 1e-6
    ? 0
    : (patch.localFloorMeters - patch.originMeters[1]) / patch.verticalAxis[1];
  const target: Vec2 = [
    patch.widthMeters / 2,
    floorLocal + preferredCenterAboveFloor(
      preferredHeight,
      assetSize[1],
      densityRules.aimBandMetersAboveFloor,
      margin,
    ),
  ];
  let best: Readonly<{ center: Vec2; slotScore: number }> | undefined;
  for (let row = 0; row <= patch.occupancy.rows - requiredRows; row += 1) {
    for (let column = 0; column <= patch.occupancy.columns - requiredColumns; column += 1) {
      if (rectangleSum(
        integral,
        patch.occupancy.columns,
        column,
        row,
        requiredColumns,
        requiredRows,
      ) !== requiredCells) continue;
      const center: Vec2 = [
        rounded((column + requiredColumns / 2) * cellSize),
        rounded((row + requiredRows / 2) * cellSize),
      ];
      const bottomAboveFloor = center[1] - floorLocal - assetSize[1] / 2;
      const topAboveFloor = center[1] - floorLocal + assetSize[1] / 2;
      const intersectsAimBand = bottomAboveFloor < densityRules.aimBandMetersAboveFloor[1]
        && topAboveFloor > densityRules.aimBandMetersAboveFloor[0];
      if (intersectsAimBand || bottomAboveFloor < 0) continue;
      const slotScore = Math.abs(center[0] - target[0]) / Math.max(1, patch.widthMeters)
        + Math.abs(center[1] - target[1]) / Math.max(1, patch.heightMeters);
      if (!best || slotScore < best.slotScore) best = { center, slotScore };
    }
  }
  return best;
};

const targetZones = (
  analysis: DecorationPlacementAnalysis,
  intent: PlacementIntent,
) => {
  if (intent.target.kind === "zones") {
    const ids = intent.target.zoneIds;
    return analysis.zones.filter((zone) => ids.includes(zone.id));
  }
  const ids = intent.target.siteIds;
  return analysis.zones.filter((zone) => zone.sourceIds.some((id) => ids.includes(id)));
};

const isTargetPatch = (
  analysis: DecorationPlacementAnalysis,
  patch: PlacementWallPatch,
  intent: PlacementIntent,
): boolean => {
  if (intent.target.kind === "zones") {
    if (intent.target.zoneIds.includes(patch.zoneId)) return true;
    return analysis.zones.some((zone) =>
      intent.target.kind === "zones"
      && intent.target.zoneIds.includes(zone.id)
      && zone.eligiblePatchZoneIds.includes(patch.zoneId));
  }
  const ids = intent.target.siteIds;
  return patch.siteReviewIds.some((id) => ids.includes(id));
};

const candidatesForIntent = ({
  analysis,
  densityRules,
  intent,
  assetSize,
}: CandidateContext): DecorationCandidate[] => {
  const anchors = targetZones(analysis, intent);
  const anchorCenter = anchors.length === 0
    ? [0, 0] as const
    : [
        anchors.reduce((sum, anchor) => sum + anchor.centerMeters[0], 0) / anchors.length,
        anchors.reduce((sum, anchor) => sum + anchor.centerMeters[2], 0) / anchors.length,
      ] as const;
  return analysis.patches.flatMap((patch): DecorationCandidate[] => {
    if (
      !isTargetPatch(analysis, patch, intent)
      || patch.widthMeters < (intent.minimumWallWidthMeters ?? 0)
      || (intent.requiredWallPatchId !== undefined && patch.id !== intent.requiredWallPatchId)
      || (!intent.allowQuietSpawn && patch.quietSpawnZone)
      || (!intent.allowRopeExclusion && patch.ropeExclusionIds.length > 0)
    ) return [];
    const slot = bestSlot(patch, assetSize, intent.preferredHeight, densityRules);
    if (!slot) return [];
    const center = worldCenter(patch, slot.center);
    const dx = anchorCenter[0] - patch.centerMeters[0];
    const dz = anchorCenter[1] - patch.centerMeters[2];
    const anchorDistance = Math.hypot(dx, dz);
    const facing = anchorDistance <= 1e-6
      ? 1
      : (patch.gameplayFacingNormal[0] * dx + patch.gameplayFacingNormal[2] * dz)
        / anchorDistance;
    const oversize = Math.max(
      0,
      patch.surfaceAreaSquareMeters - assetSize[0] * assetSize[1],
    );
    const targetRouteDistance = Math.min(...anchors.map((anchor) =>
      patch.routeDistancesMeters[anchor.id] ?? Number.POSITIVE_INFINITY));
    const centerAboveFloor = center[1] - patch.localFloorMeters;
    const score = slot.slotScore
      + targetRouteDistance / 100
      + (1 - facing) * 0.2
      + oversize / Math.max(1, patch.surfaceAreaSquareMeters) * 0.08
      + (1 - patch.occupancyRatio) * 0.25
      - Math.min(0.08, patch.reachableSampleCount / 150);
    return [{
      wallPatchId: patch.id,
      zoneId: patch.zoneId,
      wallWidthMeters: patch.widthMeters,
      localCenterMeters: slot.center,
      worldCenterMeters: center,
      sizeMeters: assetSize,
      heightAboveFloorIntervalMeters: [
        rounded(centerAboveFloor - assetSize[1] / 2),
        rounded(centerAboveFloor + assetSize[1] / 2),
      ],
      score: rounded(score),
      quietSpawnZone: patch.quietSpawnZone,
      ropeExclusionIds: patch.ropeExclusionIds,
      siteReviewIds: patch.siteReviewIds,
      routeDistancesMeters: patch.routeDistancesMeters,
    }];
  }).sort((left, right) => left.score - right.score
    || left.wallPatchId.localeCompare(right.wallPatchId));
};

const distance3 = (left: Vec3, right: Vec3): number => Math.hypot(
  left[0] - right[0],
  left[1] - right[1],
  left[2] - right[2],
);

const clusterIdForZone = (zoneId: string): string => {
  if (zoneId === "rope-15" || zoneId === "rope-16") return "central-vertical";
  if (zoneId === "rope-17") return "eastern-vertical";
  if (zoneId === "rope-18") return "western-vertical";
  if (zoneId === "mid-long-wall") return "central-vertical";
  if (zoneId === "mid-upper-horizontal-wall") return "eastern-vertical";
  return zoneId;
};

const clusterIdForIntent = (
  analysis: DecorationPlacementAnalysis,
  intent: PlacementIntent,
): string => {
  const zone = targetZones(analysis, intent)[0];
  if (!zone) throw new Error(`Placement intent ${intent.id} references an unknown target`);
  return clusterIdForZone(zone.id);
};

type SelectionState = {
  readonly usedPatches: Set<string>;
  readonly selectedByAsset: Map<string, DecorationCandidate[]>;
  readonly selectedByCluster: Map<string, DecorationCandidate[]>;
};

const centerOfCandidates = (candidates: readonly DecorationCandidate[]): Vec3 => [
  candidates.reduce((sum, candidate) => sum + candidate.worldCenterMeters[0], 0)
    / candidates.length,
  candidates.reduce((sum, candidate) => sum + candidate.worldCenterMeters[1], 0)
    / candidates.length,
  candidates.reduce((sum, candidate) => sum + candidate.worldCenterMeters[2], 0)
    / candidates.length,
];

const selectCandidate = (
  ranked: readonly DecorationCandidate[],
  assetKey: string,
  clusterId: string,
  densityRules: PlacementBriefs["densityRules"],
  state: SelectionState,
  requiredWallPatchId?: string,
): DecorationCandidate | null => {
  const selected = ranked.find((candidate) => {
    if (state.usedPatches.has(candidate.wallPatchId)) return false;
    if ((state.selectedByAsset.get(assetKey) ?? []).some((existing) =>
      distance3(existing.worldCenterMeters, candidate.worldCenterMeters)
        < densityRules.minimumRepeatSpacingMeters)) return false;
    if (candidate.wallPatchId !== requiredWallPatchId) {
      const sameCluster = state.selectedByCluster.get(clusterId) ?? [];
      if (
        sameCluster.length > 0
        && distance3(centerOfCandidates(sameCluster), candidate.worldCenterMeters)
          > densityRules.decorationClusterSpacingMeters[1]
      ) return false;
      for (const [otherClusterId, otherCandidates] of state.selectedByCluster) {
        if (otherClusterId === clusterId || otherCandidates.length === 0) continue;
        if (
          otherCandidates.some((existing) =>
            distance3(existing.worldCenterMeters, candidate.worldCenterMeters)
              < densityRules.decorationClusterSpacingMeters[0])
        ) return false;
      }
    }
    return true;
  }) ?? null;
  if (!selected) return null;
  state.usedPatches.add(selected.wallPatchId);
  const priorAsset = state.selectedByAsset.get(assetKey) ?? [];
  priorAsset.push(selected);
  state.selectedByAsset.set(assetKey, priorAsset);
  const priorCluster = state.selectedByCluster.get(clusterId) ?? [];
  priorCluster.push(selected);
  state.selectedByCluster.set(clusterId, priorCluster);
  return selected;
};

const reviewedCandidates = (
  ranked: readonly DecorationCandidate[],
  selected: DecorationCandidate | null,
  candidateCount: number,
): DecorationCandidate[] => {
  const alternatives = ranked
    .filter((candidate) => candidate.wallPatchId !== selected?.wallPatchId)
    .slice(0, Math.max(0, candidateCount - (selected ? 1 : 0)));
  return selected ? [selected, ...alternatives] : alternatives;
};

const accentCoverageByZone = (
  analysis: DecorationPlacementAnalysis,
  placements: readonly DecorationCandidate[],
): DecorationZoneAccentCoverage[] => [...new Set(
  analysis.patches.map((patch) => patch.zoneId),
)].sort().map((zoneId) => {
  const patches = analysis.patches.filter((patch) => patch.zoneId === zoneId);
  const zonePlacements = placements.filter((placement) => placement.zoneId === zoneId);
  const maximumDistance = zonePlacements.length === 0
    ? null
    : Math.max(...patches.map((patch) => Math.min(...zonePlacements.map((placement) =>
        Math.hypot(
          patch.centerMeters[0] - placement.worldCenterMeters[0],
          patch.centerMeters[2] - placement.worldCenterMeters[2],
        )))));
  return {
    zoneId,
    wallPatchCount: patches.length,
    selectedPlacementCount: zonePlacements.length,
    maximumPlanarDistanceToPlacementMeters: maximumDistance === null
      ? null
      : rounded(maximumDistance),
  };
});

export const buildDecorationCandidatePlan = async (
  mapDirectory: string,
  options: Readonly<{ authoringContents?: string }> = {},
): Promise<DecorationCandidatePlan> => {
  const [briefs, decorationPlan] = await Promise.all([
    loadPlacementBriefs(mapDirectory),
    loadDecorationPlan(mapDirectory),
  ]);
  const analysis = await analyzeDecorationPlacement(mapDirectory, {
    policy: {
      quietSpawnRadiusMeters: briefs.densityRules.quietSpawnRadiusMeters,
      ropeExclusionPaddingMeters: briefs.densityRules.ropeExclusionPaddingMeters,
      siteReviewRingMeters: briefs.densityRules.siteReviewRingMeters,
    },
    zones: briefs.zones.map((zone) => ({ ...zone, kind: "route" as const })),
    exclusions: briefs.exclusions,
    ...(options.authoringContents !== undefined
      ? { authoringContents: options.authoringContents }
      : {}),
  });
  if (
    analysis.mapName !== briefs.mapName
    || decorationPlan.mapName !== briefs.mapName
  ) throw new Error("Decoration placement inputs are for different maps");
  if (decorationPlan.stage !== "placement-review") {
    throw new Error("Decoration assets must be approved before candidate planning");
  }
  const assetById = new Map(decorationPlan.assets.map((asset) => [asset.id, asset]));
  const rankedByIntent = briefs.intents.map((intent) => {
    const asset = assetById.get(intent.assetId);
    if (!asset) throw new Error(`Placement intent ${intent.id} references unknown asset ${intent.assetId}`);
    const assetSize = intent.sizeMeters ?? asset.nominalSizeMeters;
    return {
      intent,
      clusterId: clusterIdForIntent(analysis, intent),
      ranked: candidatesForIntent({
        analysis,
        densityRules: briefs.densityRules,
        intent,
        assetSize,
      }),
    };
  });
  const state: SelectionState = {
    usedPatches: new Set<string>(),
    selectedByAsset: new Map<string, DecorationCandidate[]>(),
    selectedByCluster: new Map<string, DecorationCandidate[]>(),
  };
  const intents = rankedByIntent.map(({ intent, clusterId, ranked }): PlannedPlacementIntent => {
    const selected = selectCandidate(
      ranked,
      intent.assetId,
      clusterId,
      briefs.densityRules,
      state,
    );
    return {
      ...intent,
      clusterId,
      candidates: reviewedCandidates(ranked, selected, intent.candidateCount),
      selectedCandidate: selected,
    };
  });
  const assetGapIntents = briefs.assetGaps.flatMap((gap): PlannedAssetGapIntent[] =>
    Array.from({ length: gap.count }, (_, index): PlannedAssetGapIntent => {
      const targetZoneId = gap.targetZoneIds[index % gap.targetZoneIds.length];
      if (!targetZoneId) throw new Error(`Asset gap ${gap.id} has no target zone`);
      const id = `${gap.id}-${index + 1}`;
      const requiredWallPatchId = gap.requiredWallPatchIds?.[index];
      const intent: PlacementIntent = {
        id,
        assetId: `planned:${id}`,
        target: { kind: "zones", zoneIds: [targetZoneId] },
        preferredHeight: gap.preferredHeight,
        sizeMeters: gap.nominalSizeMeters,
        ...(gap.minimumWallWidthMeters
          ? { minimumWallWidthMeters: gap.minimumWallWidthMeters }
          : {}),
        ...(requiredWallPatchId ? { requiredWallPatchId } : {}),
        candidateCount: 3,
        allowQuietSpawn: targetZoneId === "defender-spawn",
        allowRopeExclusion: false,
        rationale: gap.brief,
      };
      const clusterId = clusterIdForZone(targetZoneId);
      const ranked = candidatesForIntent({
        analysis,
        densityRules: briefs.densityRules,
        intent,
        assetSize: gap.nominalSizeMeters,
      });
      const selected = selectCandidate(
        ranked,
        intent.assetId,
        clusterId,
        briefs.densityRules,
        state,
        requiredWallPatchId,
      );
      return {
        id,
        assetGapId: gap.id,
        kind: gap.kind,
        targetZoneId,
        clusterId,
        sizeMeters: gap.nominalSizeMeters,
        preferredHeight: gap.preferredHeight,
        ...(gap.minimumWallWidthMeters
          ? { minimumWallWidthMeters: gap.minimumWallWidthMeters }
          : {}),
        ...(requiredWallPatchId ? { requiredWallPatchId } : {}),
        rationale: gap.brief,
        candidates: reviewedCandidates(ranked, selected, 3),
        selectedCandidate: selected,
      };
    }));
  const plannedNewAssetCount = briefs.assetGaps.reduce((sum, gap) => sum + gap.count, 0);
  const baselineWallTreatments = planBaselineWallTreatments(analysis, briefs);
  const selectedPlacements = [...intents, ...assetGapIntents].flatMap(
    (intent) => intent.selectedCandidate ? [intent.selectedCandidate] : [],
  );
  const attackerAuthoredPlacementCount = selectedPlacements.filter(
    (placement) => placement.zoneId === "attacker-spawn",
  ).length;
  return {
    schemaVersion: 1,
    mapName: briefs.mapName,
    stage: "placement-review",
    coordinateSystem: "right-handed-y-up",
    linearUnit: "meter",
    wallSourceSha256: analysis.wallAnalysis.source.sha256,
    collisionHeightfieldSourceSha256: analysis.collisionHeightfieldSource.sha256,
    authoringSourceSha256: analysis.authoringSource.sha256,
    navigationSourceSha256: analysis.navigation.source?.sha256 ?? null,
    densityRules: briefs.densityRules,
    baselineRules: briefs.baselineRules,
    analysisPolicy: analysis.policy,
    zones: briefs.zones,
    exclusions: briefs.exclusions,
    summary: {
      approvedSourceAssetCount: decorationPlan.assets.filter(
        (asset) => asset.approval === "approved",
      ).length,
      approvedAssetPlacementCount: briefs.intents.length,
      plannedNewAssetCount,
      totalPlannedPlacementCount: briefs.intents.length + plannedNewAssetCount,
      targetUniqueAssetCount: decorationPlan.assets.length + plannedNewAssetCount,
      gameplayFacingWallPatchCount: analysis.patches.length,
      baselineTreatedWallPatchCount: baselineWallTreatments.length,
      attackerAuthoredPlacementCount,
      navigationRouteCount: analysis.navigation.routes.length,
      navPathAssignedWallPatchCount: analysis.patches.filter(
        (patch) => patch.zoneAssignmentMethod === "nav-path",
      ).length,
    },
    baselineWallTreatments,
    accentCoverageByZone: accentCoverageByZone(analysis, selectedPlacements),
    intents,
    assetGapIntents,
    assetGaps: briefs.assetGaps,
  };
};
