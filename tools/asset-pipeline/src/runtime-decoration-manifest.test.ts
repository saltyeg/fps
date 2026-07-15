import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildRuntimeDecorationManifest,
  loadRuntimeDecorationManifestInputs,
  RUNTIME_DECORATION_OPACITY_BY_KIND,
  writeRuntimeDecorationManifest,
  type RuntimeDecorationAssetPlanInput,
  type RuntimeDecorationCandidatePlanInput,
  type RuntimeDecorationPlacementAnalysisInput,
} from "./runtime-decoration-manifest";

const assetPlan = (): RuntimeDecorationAssetPlanInput => ({
  mapName: "split",
  assets: [
    {
      id: "approved-sign",
      kind: "signage",
      file: "decoration/assets/approved-sign.png",
      approval: "approved",
      blendMode: "alpha",
      colorSpace: "srgb",
    },
    {
      id: "pending-mural",
      kind: "mural",
      file: "decoration/assets/pending-mural.png",
      approval: "pending",
      blendMode: "opaque",
      colorSpace: "srgb",
    },
    {
      id: "catalogued-gap",
      kind: "surface-detail",
      file: "decoration/assets/catalogued-gap.png",
      approval: "approved",
      blendMode: "alpha",
      colorSpace: "srgb",
    },
  ],
});

const selectedCandidate = (wallPatchId = "wall-1") => ({
  wallPatchId,
  worldCenterMeters: [10, 2.5, -4] as const,
  sizeMeters: [2.4, 1.2] as const,
});

const candidatePlan = (): RuntimeDecorationCandidatePlanInput => ({
  mapName: "split",
  intents: [
    {
      id: "sign-placement",
      assetId: "approved-sign",
      selectedCandidate: selectedCandidate(),
    },
    {
      id: "unselected-placement",
      assetId: "approved-sign",
      selectedCandidate: null,
    },
    {
      id: "pending-placement",
      assetId: "pending-mural",
      selectedCandidate: selectedCandidate(),
    },
  ],
  assetGapIntents: [],
});

const placementAnalysis = (): RuntimeDecorationPlacementAnalysisInput => ({
  mapName: "split",
  patches: [
    {
      id: "wall-1",
      gameplayFacingNormal: [0, 0, 1],
      horizontalAxis: [1, 0, 0],
      verticalAxis: [0, 1, 0],
    },
  ],
});

describe("runtime decoration manifest", () => {
  it("emits only selected approved-source placements and resolves wall orientation", () => {
    const manifest = buildRuntimeDecorationManifest(
      assetPlan(),
      candidatePlan(),
      placementAnalysis(),
    );

    expect(manifest).toEqual({
      schemaVersion: 1,
      mapName: "split",
      coordinateSystem: "right-handed-y-up",
      linearUnit: "meter",
      placements: [
        {
          id: "sign-placement",
          assetId: "approved-sign",
          file: "decoration/assets/approved-sign.png",
          kind: "signage",
          blendMode: "alpha",
          colorSpace: "srgb",
          worldCenterMeters: [10, 2.5, -4],
          sizeMeters: [2.4, 1.2],
          gameplayFacingNormal: [0, 0, 1],
          horizontalAxis: [1, 0, 0],
          verticalAxis: [0, 1, 0],
          opacity: RUNTIME_DECORATION_OPACITY_BY_KIND.signage,
        },
      ],
    });
  });

  it("rejects missing source assets and wall patches", () => {
    const baseMissingAsset = candidatePlan();
    const missingAsset = {
      ...baseMissingAsset,
      intents: baseMissingAsset.intents.map((intent, index) => index === 0
        ? { ...intent, assetId: "not-in-the-plan" }
        : intent),
    };
    expect(() => buildRuntimeDecorationManifest(
      assetPlan(),
      missingAsset,
      placementAnalysis(),
    )).toThrow("Runtime decoration sign-placement references missing asset not-in-the-plan");

    const baseMissingPatch = candidatePlan();
    const missingPatch = {
      ...baseMissingPatch,
      intents: baseMissingPatch.intents.map((intent, index) => index === 0
        ? { ...intent, selectedCandidate: selectedCandidate("not-in-analysis") }
        : intent),
    };
    expect(() => buildRuntimeDecorationManifest(
      assetPlan(),
      missingPatch,
      placementAnalysis(),
    )).toThrow("Runtime decoration sign-placement references missing wall patch not-in-analysis");
  });

  it("rejects duplicate source identifiers, wall patches, and output placement ids", () => {
    const baseDuplicateAssets = assetPlan();
    const duplicateAssets = {
      ...baseDuplicateAssets,
      assets: [...baseDuplicateAssets.assets, { ...baseDuplicateAssets.assets[0]! }],
    };
    expect(() => buildRuntimeDecorationManifest(
      duplicateAssets,
      candidatePlan(),
      placementAnalysis(),
    )).toThrow("Runtime decoration asset ids must be unique: approved-sign");

    const baseDuplicatePatches = placementAnalysis();
    const duplicatePatches = {
      ...baseDuplicatePatches,
      patches: [...baseDuplicatePatches.patches, { ...baseDuplicatePatches.patches[0]! }],
    };
    expect(() => buildRuntimeDecorationManifest(
      assetPlan(),
      candidatePlan(),
      duplicatePatches,
    )).toThrow("Runtime decoration wall patch ids must be unique: wall-1");

    const baseDuplicatePlacements = candidatePlan();
    const duplicatePlacements = {
      ...baseDuplicatePlacements,
      intents: [
        ...baseDuplicatePlacements.intents,
        {
          id: "sign-placement",
          assetId: "approved-sign",
          selectedCandidate: selectedCandidate(),
        },
      ],
    };
    expect(() => buildRuntimeDecorationManifest(
      assetPlan(),
      duplicatePlacements,
      placementAnalysis(),
    )).toThrow("Runtime decoration placement ids must be unique: sign-placement");
  });

  it("skips current asset gaps but includes a selected gap with an explicit future asset", () => {
    const baseCandidates = candidatePlan();
    const candidates = {
      ...baseCandidates,
      assetGapIntents: [
        {
          id: "unmapped-gap",
          selectedCandidate: selectedCandidate(),
        },
        {
          id: "catalogued-gap-placement",
          assetGapId: "catalogued-gap",
          selectedCandidate: selectedCandidate(),
        },
        {
          id: "mapped-gap",
          selectedCandidate: selectedCandidate(),
          futureAsset: {
            assetId: "future-grime",
            file: "decoration/assets/future-grime.png",
            kind: "weathering-mask" as const,
            blendMode: "multiply" as const,
            colorSpace: "linear" as const,
          },
        },
      ],
    };

    const manifest = buildRuntimeDecorationManifest(assetPlan(), candidates, placementAnalysis());

    expect(manifest.placements.map((placement) => placement.id)).toEqual([
      "sign-placement",
      "catalogued-gap-placement",
      "mapped-gap",
    ]);
    expect(manifest.placements[1]).toMatchObject({
      assetId: "catalogued-gap",
      file: "decoration/assets/catalogued-gap.png",
      kind: "surface-detail",
    });
    expect(manifest.placements[2]).toMatchObject({
      assetId: "future-grime",
      file: "decoration/assets/future-grime.png",
      kind: "weathering-mask",
      opacity: RUNTIME_DECORATION_OPACITY_BY_KIND["weathering-mask"],
    });
  });

  it("loads the three planning files and writes a generated manifest", async () => {
    const mapDirectory = await mkdtemp(join(tmpdir(), "runtime-decoration-"));
    await mkdir(join(mapDirectory, "decoration"));
    await Promise.all([
      writeFile(join(mapDirectory, "decoration-plan.json"), JSON.stringify(assetPlan())),
      writeFile(
        join(mapDirectory, "decoration", "candidate-plan.json"),
        JSON.stringify(candidatePlan()),
      ),
      writeFile(
        join(mapDirectory, "decoration", "placement-analysis.json"),
        JSON.stringify(placementAnalysis()),
      ),
    ]);

    const inputs = await loadRuntimeDecorationManifestInputs(mapDirectory);
    const manifest = buildRuntimeDecorationManifest(
      inputs.assetPlan,
      inputs.candidatePlan,
      inputs.placementAnalysis,
    );
    const outputPath = join(mapDirectory, "generated", "runtime-decoration.json");
    await writeRuntimeDecorationManifest(outputPath, manifest);

    expect(JSON.parse(await readFile(outputPath, "utf8"))).toEqual(manifest);
  });
});
