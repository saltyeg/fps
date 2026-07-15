import { DEFAULT_MOVEMENT_CONFIG } from "@fps/shared";
import { describe, expect, it } from "vitest";
import { buildDecorationCandidatePlan } from "./decoration-candidate-plan";

describe("decoration candidate plan", () => {
  it("turns the approved Split style into geometry-backed placement candidates", async () => {
    const plan = await buildDecorationCandidatePlan("maps/split");

    expect(plan.summary).toMatchObject({
      approvedSourceAssetCount: 11,
      approvedAssetPlacementCount: 20,
      plannedNewAssetCount: 24,
      totalPlannedPlacementCount: 44,
      targetUniqueAssetCount: 35,
      baselineTreatedWallPatchCount: 330,
      attackerAuthoredPlacementCount: 6,
      navigationRouteCount: 20,
      navPathAssignedWallPatchCount: 330,
    });
    expect(plan.analysisPolicy.maximumStepHeightMeters).toBe(
      DEFAULT_MOVEMENT_CONFIG.maximumStepHeightMeters,
    );
    expect(plan.navigationSourceSha256).not.toBeNull();
    expect(plan.intents).toHaveLength(20);
    expect(plan.assetGapIntents).toHaveLength(24);
    expect(plan.intents.every((intent) => intent.candidates.length > 0)).toBe(true);
    expect(plan.intents.every((intent) => intent.selectedCandidate !== null)).toBe(true);
    expect(plan.assetGapIntents.every((intent) => intent.candidates.length > 0)).toBe(true);
    expect(plan.assetGapIntents.every((intent) => intent.selectedCandidate !== null)).toBe(true);
    const everyIntent = [...plan.intents, ...plan.assetGapIntents];
    expect(new Set(everyIntent.map((intent) => intent.selectedCandidate?.wallPatchId)).size).toBe(44);
    const attackerPlacements = everyIntent.filter(
      (intent) => intent.selectedCandidate?.zoneId === "attacker-spawn",
    );
    expect(attackerPlacements).toHaveLength(6);
    expect(attackerPlacements.every(
      (intent) => intent.selectedCandidate?.quietSpawnZone === false
        && intent.selectedCandidate.ropeExclusionIds.length === 0,
    )).toBe(true);
    const midPlacements = everyIntent.filter(
      (intent) => intent.selectedCandidate?.zoneId === "central-vertical",
    );
    expect(midPlacements).toHaveLength(10);
    const midIdentityPlacements = midPlacements.filter(
      (intent) => intent.id.startsWith("mid-route-identity-panels-"),
    );
    expect(midIdentityPlacements).toHaveLength(2);
    const midIdentityGap = plan.assetGaps.find(
      (gap) => gap.id === "mid-route-identity-panels",
    );
    expect(midIdentityGap?.minimumWallWidthMeters).toBe(7.5);
    expect(midIdentityPlacements.every(
      (intent) => (intent.selectedCandidate?.wallWidthMeters ?? 0)
        >= (midIdentityGap?.minimumWallWidthMeters ?? Number.POSITIVE_INFINITY),
    )).toBe(true);
    expect(Math.max(...midIdentityPlacements.map(
      (intent) => intent.selectedCandidate?.wallWidthMeters ?? 0,
    ))).toBeGreaterThanOrEqual(15);
    const midCoverage = plan.accentCoverageByZone.find(
      (coverage) => coverage.zoneId === "central-vertical",
    );
    expect(midCoverage).toMatchObject({
      wallPatchCount: 47,
      selectedPlacementCount: 10,
    });
    expect(midCoverage?.maximumPlanarDistanceToPlacementMeters)
      .toBeLessThanOrEqual(12.5);
    const upperMidWallDecal = plan.assetGapIntents.find(
      (intent) => intent.id === "mid-horizontal-wall-decal-1",
    );
    expect(upperMidWallDecal?.selectedCandidate).toMatchObject({
      wallPatchId: "wall-056be3ac9675",
      wallWidthMeters: 8.213123,
    });
    const attackerASign = plan.intents.find(
      (intent) => intent.id === "attacker-west-a-wayfinding",
    )?.selectedCandidate;
    const attackerBSign = plan.intents.find(
      (intent) => intent.id === "attacker-east-b-wayfinding",
    )?.selectedCandidate;
    expect(attackerASign).not.toBeNull();
    expect(attackerBSign).not.toBeNull();
    if (attackerASign && attackerBSign) {
      expect(attackerASign.routeDistancesMeters["site-a"]!
        + plan.baselineRules.routeBiasThresholdMeters)
        .toBeLessThanOrEqual(attackerASign.routeDistancesMeters["site-b"]!);
      expect(attackerBSign.routeDistancesMeters["site-b"]!
        + plan.baselineRules.routeBiasThresholdMeters)
        .toBeLessThanOrEqual(attackerBSign.routeDistancesMeters["site-a"]!);
    }
    expect(plan.baselineWallTreatments).toHaveLength(
      plan.summary.gameplayFacingWallPatchCount,
    );
    expect(new Set(plan.baselineWallTreatments.map((treatment) => treatment.wallPatchId)).size)
      .toBe(plan.summary.gameplayFacingWallPatchCount);
    expect(plan.baselineWallTreatments.every((treatment) => treatment.finishId.length > 0))
      .toBe(true);
    expect(plan.baselineWallTreatments.every(
      (treatment) => treatment.coverageMode === "full-surface"
        && treatment.aimBandMode === "low-frequency-material",
    )).toBe(true);
    const aimBand = plan.densityRules.aimBandMetersAboveFloor;
    for (const intent of everyIntent) {
      const interval = intent.selectedCandidate?.heightAboveFloorIntervalMeters;
      expect(interval).toBeDefined();
      if (!interval) continue;
      expect(interval[1] <= aimBand[0] || interval[0] >= aimBand[1]).toBe(true);
    }
    for (let leftIndex = 0; leftIndex < everyIntent.length; leftIndex += 1) {
      const left = everyIntent[leftIndex];
      if (!left?.selectedCandidate) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < everyIntent.length; rightIndex += 1) {
        const right = everyIntent[rightIndex];
        if (!right?.selectedCandidate) continue;
        const leftPoint = left.selectedCandidate.worldCenterMeters;
        const rightPoint = right.selectedCandidate.worldCenterMeters;
        const separation = Math.hypot(
          leftPoint[0] - rightPoint[0],
          leftPoint[1] - rightPoint[1],
          leftPoint[2] - rightPoint[2],
        );
        if (left.clusterId !== right.clusterId) {
          expect(separation).toBeGreaterThanOrEqual(
            plan.densityRules.decorationClusterSpacingMeters[0],
          );
        }
      }
    }
    for (const intent of plan.intents) {
      const selected = intent.selectedCandidate;
      expect(selected).not.toBeNull();
      if (!selected) continue;
      if (!intent.allowQuietSpawn) expect(selected.quietSpawnZone).toBe(false);
      if (!intent.allowRopeExclusion) expect(selected.ropeExclusionIds).toEqual([]);
    }
  }, 15_000);
});
