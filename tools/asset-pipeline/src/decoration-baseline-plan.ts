import type {
  DecorationPlacementAnalysis,
  PlacementWallPatch,
} from "./decoration-placement-analysis";
import type { PlacementBriefs } from "./placement-briefs";

export type BaselineFinishId =
  | "quiet-concrete"
  | "neutral-transit"
  | "a-transit"
  | "b-transit"
  | "utility-concrete"
  | "site-a-perimeter"
  | "site-b-perimeter";

export type BaselineWallTreatment = Readonly<{
  wallPatchId: string;
  zoneId: string;
  finishId: BaselineFinishId;
  coverageMode: "full-surface";
  aimBandMode: "low-frequency-material";
  maximumContrast: number;
}>;

const finishFor = (
  patch: PlacementWallPatch,
  routeBiasThresholdMeters: number,
): BaselineFinishId => {
  if (patch.quietSpawnZone) return "quiet-concrete";
  if (patch.zoneId === "site-a") return "site-a-perimeter";
  if (patch.zoneId === "site-b") return "site-b-perimeter";
  if (patch.zoneId.includes("vertical")) return "utility-concrete";
  const routeToA = patch.routeDistancesMeters["site-a"];
  const routeToB = patch.routeDistancesMeters["site-b"];
  if (routeToA !== undefined && routeToB !== undefined) {
    if (routeToA + routeBiasThresholdMeters <= routeToB) return "a-transit";
    if (routeToB + routeBiasThresholdMeters <= routeToA) return "b-transit";
  }
  return "neutral-transit";
};

export const planBaselineWallTreatments = (
  analysis: DecorationPlacementAnalysis,
  briefs: Pick<PlacementBriefs, "baselineRules">,
): BaselineWallTreatment[] => analysis.patches.map((patch) => ({
    wallPatchId: patch.id,
    zoneId: patch.zoneId,
    finishId: finishFor(patch, briefs.baselineRules.routeBiasThresholdMeters),
    coverageMode: "full-surface",
    aimBandMode: "low-frequency-material",
    maximumContrast: patch.quietSpawnZone
      ? briefs.baselineRules.quietZoneContrast
      : briefs.baselineRules.standardContrast,
  }));
