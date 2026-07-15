import { describe, expect, it } from "vitest";
import {
  DEFAULT_MOVEMENT_CONFIG,
  heightfieldCapsuleGround,
  moveCapsuleInWorld,
} from "@fps/shared";
import { loadRuntimeMap } from "./map";

describe("generated Split runtime map", () => {
  it("loads the finalized five-player spawns for both teams without fallbacks", async () => {
    const map = await loadRuntimeMap("split");
    expect(map.fallbackSpawnTeams).toEqual([]);
    expect(map.spawns.attackers).toHaveLength(5);
    expect(map.spawns.defenders).toHaveLength(5);
  });

  it("contains a real wall transition that blocks the gameplay capsule", async () => {
    const map = await loadRuntimeMap("split");
    const heightfield = map.world.heightfield;
    expect(heightfield).toBeDefined();
    if (!heightfield) return;

    const directions = [
      { x: heightfield.cellSize, z: 0 },
      { x: -heightfield.cellSize, z: 0 },
      { x: 0, z: heightfield.cellSize },
      { x: 0, z: -heightfield.cellSize },
    ] as const;
    let blockingTransition:
      | { blockedX: boolean; blockedZ: boolean; riseMeters: number }
      | undefined;

    for (let row = 1; row < heightfield.rows - 1 && !blockingTransition; row += 1) {
      for (let column = 1; column < heightfield.columns - 1 && !blockingTransition; column += 1) {
        const x = heightfield.originX + (column + 0.5) * heightfield.cellSize;
        const z = heightfield.originZ + (row + 0.5) * heightfield.cellSize;
        const startGround = heightfieldCapsuleGround(
          heightfield,
          x,
          z,
          DEFAULT_MOVEMENT_CONFIG.capsuleRadiusMeters,
        );
        if (startGround === undefined) continue;

        for (const direction of directions) {
          const candidateGround = heightfieldCapsuleGround(
            heightfield,
            x + direction.x,
            z + direction.z,
            DEFAULT_MOVEMENT_CONFIG.capsuleRadiusMeters,
          );
          if (
            candidateGround === undefined ||
            candidateGround - startGround <= DEFAULT_MOVEMENT_CONFIG.maximumStepHeightMeters
          ) {
            continue;
          }
          const movement = moveCapsuleInWorld(
            { x, y: startGround, z },
            { x: direction.x, y: 0, z: direction.z },
            DEFAULT_MOVEMENT_CONFIG.standingCapsuleHeightMeters,
            map.world,
            DEFAULT_MOVEMENT_CONFIG,
          );
          if (movement.blockedX || movement.blockedZ) {
            blockingTransition = {
              blockedX: movement.blockedX,
              blockedZ: movement.blockedZ,
              riseMeters: candidateGround - startGround,
            };
            break;
          }
        }
      }
    }

    expect(blockingTransition).toBeDefined();
    expect(blockingTransition?.riseMeters).toBeGreaterThan(
      DEFAULT_MOVEMENT_CONFIG.maximumStepHeightMeters,
    );
    expect(blockingTransition?.blockedX || blockingTransition?.blockedZ).toBe(true);
  });
});
