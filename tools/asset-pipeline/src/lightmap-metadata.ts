import type { MapAuthoring } from "@fps/shared";

export type LightmapBakeMetadata = Readonly<{
  quality: "high";
  resolution: number;
  samples: number;
  marginPixels: number;
  encoder: string;
}>;

export const mergeLightmapMetadata = (
  currentMetadata: Readonly<Record<string, unknown>>,
  latestAuthoring: MapAuthoring,
  bake: LightmapBakeMetadata,
): Record<string, unknown> => {
  const {
    artApproval: _obsoleteApproval,
    buyZones: _obsoleteBuyZones,
    ...current
  } = currentMetadata;
  const artifacts = typeof current.artifacts === "object" && current.artifacts !== null
    ? current.artifacts as Record<string, unknown>
    : {};
  return {
    ...current,
    schemaVersion: latestAuthoring.schemaVersion,
    spawnPoints: latestAuthoring.spawnPoints,
    bombSites: latestAuthoring.bombSites,
    ropes: latestAuthoring.ropes,
    artifacts: { ...artifacts, lightmap: "lightmap.ktx2" },
    lightmapBake: bake,
  };
};
