import { describe, expect, it } from "vitest";
import { parseMapAuthoring } from "@fps/shared";
import { mergeLightmapMetadata } from "./lightmap-metadata";

describe("lightmap metadata commit", () => {
  it("preserves authoring saved while a long bake was running", () => {
    const latest = parseMapAuthoring({
      schemaVersion: 2,
      mapName: "split",
      spawnPoints: [{ id: "new-spawn", team: "attackers", position: [1, 2, 3], yaw: 0 }],
      bombSites: [],
      ropes: [{ id: "rope-mid", x: 1, z: 2, minimumY: 0, maximumY: 5, radius: 0.75 }],
    });
    const merged = mergeLightmapMetadata({
      mapName: "split",
      spawnPoints: [{ id: "stale-spawn" }],
      buyZones: [{ id: "obsolete-buy-zone" }],
      artifacts: { visual: "visual.glb", lightmap: null },
      artApproval: { lightmap: "pending" },
    }, latest, {
      quality: "high",
      resolution: 4096,
      samples: 1024,
      marginPixels: 16,
      encoder: "uastc-quality-3-zstd-18",
    });
    expect(merged.spawnPoints).toEqual(latest.spawnPoints);
    expect(merged.ropes).toEqual(latest.ropes);
    expect(merged.artifacts).toEqual({ visual: "visual.glb", lightmap: "lightmap.ktx2" });
    expect(merged).not.toHaveProperty("artApproval");
    expect(merged).not.toHaveProperty("buyZones");
  });
});
