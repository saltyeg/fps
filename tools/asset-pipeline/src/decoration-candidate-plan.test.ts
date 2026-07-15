import { describe, expect, it } from "vitest";
import { buildDecorationCandidatePlan } from "./decoration-candidate-plan";

describe("decoration candidate plan", () => {
  it("turns the approved Split style into geometry-backed placement candidates", async () => {
    const plan = await buildDecorationCandidatePlan("maps/split");

    expect(plan.summary).toMatchObject({
      approvedSourceAssetCount: 10,
      approvedAssetPlacementCount: 18,
      plannedNewAssetCount: 17,
      totalPlannedPlacementCount: 35,
      targetUniqueAssetCount: 27,
    });
    expect(plan.intents).toHaveLength(18);
    expect(plan.assetGapIntents).toHaveLength(17);
    expect(plan.intents.every((intent) => intent.candidates.length > 0)).toBe(true);
    expect(plan.intents.every((intent) => intent.selectedCandidate !== null)).toBe(true);
    expect(plan.assetGapIntents.every((intent) => intent.candidates.length > 0)).toBe(true);
    expect(plan.assetGapIntents.every((intent) => intent.selectedCandidate !== null)).toBe(true);
    const everyIntent = [...plan.intents, ...plan.assetGapIntents];
    expect(new Set(everyIntent.map((intent) => intent.selectedCandidate?.wallPatchId)).size).toBe(35);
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
  });
});
