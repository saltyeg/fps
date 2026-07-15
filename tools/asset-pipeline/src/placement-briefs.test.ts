import { describe, expect, it } from "vitest";
import { loadPlacementBriefs, parsePlacementBriefs } from "./placement-briefs";

describe("decoration placement briefs", () => {
  it("loads the Split placement-first schedule and its asset-gap budget", async () => {
    const briefs = await loadPlacementBriefs("maps/split");

    expect(briefs.stage).toBe("placement-review");
    expect(briefs.intents).toHaveLength(20);
    expect(briefs.assetGaps.reduce((sum, gap) => sum + gap.count, 0)).toBe(23);
    expect(briefs.zones.filter((zone) => !zone.assignPatches)).toHaveLength(4);
    expect(briefs.exclusions).toHaveLength(4);
  });

  it("rejects duplicate placement intent identifiers", () => {
    const intent = {
      id: "landmark",
      assetId: "mural",
      target: { kind: "zones", zoneIds: ["center"] },
      preferredHeight: "high",
      candidateCount: 3,
      allowQuietSpawn: false,
      allowRopeExclusion: false,
      rationale: "One landmark.",
    };
    expect(() => parsePlacementBriefs({
      schemaVersion: 1,
      mapName: "test-map",
      stage: "placement-review",
      densityRules: {
        quietSpawnRadiusMeters: 10,
        ropeExclusionPaddingMeters: 0.75,
        minimumRepeatSpacingMeters: 8,
        decorationClusterSpacingMeters: [12, 18],
        aimBandMetersAboveFloor: [1.1, 2.1],
        siteReviewRingMeters: [4, 12],
        surfaceEdgeClearanceMeters: 0.1,
      },
      baselineRules: {
        routeBiasThresholdMeters: 15,
        quietZoneContrast: 0.04,
        standardContrast: 0.08,
      },
      zones: [{ id: "center", centerMeters: [0, 0, 0], sourceIds: ["anchor"] }],
      exclusions: [],
      intents: [intent, intent],
      assetGaps: [],
    })).toThrow("Placement intent ids must be unique: landmark");
  });
});
