import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDecorationPlan, parseDecorationPlan } from "./decoration-plan";

const validReviewPlan = () => ({
  schemaVersion: 1,
  mapName: "split",
  stage: "asset-review",
  artDirection: {
    name: "Weathered industrial transit",
    intent: "Readable tactical spaces with restrained, location-aware wear.",
    palette: {
      concrete: "#9aa29d",
      charcoal: "#253033",
      coral: "#d96b5f",
      teal: "#4fa99d",
      bone: "#d8d2bd",
    },
  },
  assets: [
    {
      id: "faultline-mural",
      kind: "mural",
      file: "decoration/assets/mural-faultline.png",
      authoredBy: "llm-image",
      approval: "pending",
      colorSpace: "srgb",
      blendMode: "alpha",
      nominalSizeMeters: [5.4, 2.2],
      placementGuidance: "Long landmark wall outside the head-height focus band.",
    },
  ],
  placements: [],
});

describe("decoration plan", () => {
  it("loads an asset-review plan while preserving pending approval", () => {
    const plan = parseDecorationPlan(validReviewPlan());

    expect(plan.stage).toBe("asset-review");
    expect(plan.assets).toHaveLength(1);
    expect(plan.assets[0]?.approval).toBe("pending");
    expect(plan.placements).toEqual([]);
  });

  it("rejects asset paths that escape the map directory", () => {
    const reviewPlan = validReviewPlan();
    reviewPlan.assets[0]!.file = "../../outside.png";

    expect(() => parseDecorationPlan(reviewPlan)).toThrow(
      "Decoration asset faultline-mural must stay inside the map directory",
    );
  });

  it("rejects duplicate asset identifiers", () => {
    const reviewPlan = validReviewPlan();
    reviewPlan.assets.push({ ...reviewPlan.assets[0]! });

    expect(() => parseDecorationPlan(reviewPlan)).toThrow(
      "Decoration asset ids must be unique: faultline-mural",
    );
  });

  it("does not advance to placement review while an asset is pending", () => {
    const reviewPlan = validReviewPlan();
    reviewPlan.stage = "placement-review";

    expect(() => parseDecorationPlan(reviewPlan)).toThrow(
      "All decoration assets must be approved before placement review: faultline-mural",
    );
  });

  it("reports a missing asset before a review can be presented", async () => {
    const mapDirectory = await mkdtemp(join(tmpdir(), "decoration-plan-"));
    await writeFile(
      join(mapDirectory, "decoration-plan.json"),
      JSON.stringify(validReviewPlan()),
    );

    await expect(loadDecorationPlan(mapDirectory)).rejects.toThrow(
      "Decoration asset faultline-mural is missing: decoration/assets/mural-faultline.png",
    );
  });

  it("keeps placements empty during asset review", () => {
    const reviewPlan = {
      ...validReviewPlan(),
      placements: [
        {
          id: "early-placement",
          assetId: "faultline-mural",
          wallPatchId: "wall-1",
          centerMeters: [1, 1],
          sizeMeters: [5.4, 2.2],
          rotationDegrees: 0,
          depthOffsetMeters: 0.005,
        },
      ],
    };

    expect(() => parseDecorationPlan(reviewPlan)).toThrow(
      "Decoration placements must remain empty during asset review",
    );
  });
});
