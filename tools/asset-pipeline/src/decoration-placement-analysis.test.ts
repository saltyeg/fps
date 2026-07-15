import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import {
  DEFAULT_MOVEMENT_CONFIG,
  encodeCollisionHeightfield,
  type CollisionHeightfield,
} from "@fps/shared";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeDecorationPlacement } from "./decoration-placement-analysis";
import { loadPlacementBriefs } from "./placement-briefs";

const writeWall = async (path: string): Promise<void> => {
  const document = new Document();
  const buffer = document.createBuffer("buffer");
  const positions = document
    .createAccessor("positions")
    .setType(Accessor.Type.VEC3!)
    .setArray(new Float32Array([
      0, 0, 0,
      4, 0, 0,
      4, 3, 0,
      0, 0, 0,
      4, 3, 0,
      0, 3, 0,
    ]) as Float32Array<ArrayBuffer>)
    .setBuffer(buffer);
  const indices = document
    .createAccessor("indices")
    .setType(Accessor.Type.SCALAR!)
    .setArray(new Uint32Array([0, 1, 2, 3, 4, 5]) as Uint32Array<ArrayBuffer>)
    .setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute("POSITION", positions).setIndices(indices);
  const mesh = document.createMesh("wall").addPrimitive(primitive);
  document.createScene("map").addChild(document.createNode("wall").setMesh(mesh));
  await new NodeIO().write(path, document);
};

describe("decoration placement analysis", () => {
  it("keeps a wall facing spawn-reachable floor and records its quiet spawn zone", async () => {
    const mapDirectory = await mkdtemp(join(tmpdir(), "decoration-placement-"));
    await mkdir(join(mapDirectory, "decoration"));
    await writeWall(join(mapDirectory, "collision.glb"));
    const heightfield: CollisionHeightfield = {
      originX: -1,
      originZ: -2,
      cellSize: 0.2,
      columns: 30,
      rows: 20,
      heights: Float32Array.from({ length: 600 }, (_, index) => {
        const row = Math.floor(index / 30);
        const z = -2 + (row + 0.5) * 0.2;
        return z > 0 ? 0 : Number.NaN;
      }),
    };
    await writeFile(join(mapDirectory, "collision.bin"), encodeCollisionHeightfield(heightfield));
    await writeFile(join(mapDirectory, "authoring.json"), JSON.stringify({
      schemaVersion: 2,
      mapName: "test-map",
      spawnPoints: [{
        id: "attacker-1",
        team: "attackers",
        position: [2, 0, 1],
        yaw: 0,
      }],
      bombSites: [],
      ropes: [],
    }));

    const analysis = await analyzeDecorationPlacement(mapDirectory);

    expect(analysis.mapName).toBe("test-map");
    expect(analysis.statistics).toMatchObject({
      wallPatchCount: 1,
      gameplayFacingPatchCount: 1,
    });
    expect(analysis.patches[0]).toMatchObject({
      gameplayFacingNormal: [0, 0, 1],
      localFloorMeters: 0,
      zoneId: "attacker-spawn",
      quietSpawnZone: true,
    });
  });

  it("uses the production navmesh and shared movement step height for Split", async () => {
    const briefs = await loadPlacementBriefs("maps/split");
    const analysis = await analyzeDecorationPlacement("maps/split", {
      policy: {
        quietSpawnRadiusMeters: briefs.densityRules.quietSpawnRadiusMeters,
        ropeExclusionPaddingMeters: briefs.densityRules.ropeExclusionPaddingMeters,
        siteReviewRingMeters: briefs.densityRules.siteReviewRingMeters,
      },
      zones: briefs.zones.map((zone) => ({ ...zone, kind: "route" as const })),
    });

    expect(analysis.policy.maximumStepHeightMeters).toBe(
      DEFAULT_MOVEMENT_CONFIG.maximumStepHeightMeters,
    );
    expect(analysis.navigation.source?.file).toBe("nav.bin");
    expect(analysis.navigation.routes).toHaveLength(10);
    expect(analysis.patches.length).toBeGreaterThan(250);
    expect(analysis.patches.every((patch) => patch.zoneAssignmentMethod === "nav-path")).toBe(true);
  });
});
