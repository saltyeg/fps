import type { MovementConfig } from "./config";
import { heightfieldCapsuleGround } from "./heightfield";
import type { Vec3 } from "./math";
import type { AxisAlignedBox, SimulationWorld } from "./types";

const overlapsHorizontal = (
  position: Vec3,
  radius: number,
  obstacle: AxisAlignedBox,
): boolean =>
  position.x + radius > obstacle.min.x &&
  position.x - radius < obstacle.max.x &&
  position.z + radius > obstacle.min.z &&
  position.z - radius < obstacle.max.z;

const overlapsVertical = (
  feetY: number,
  height: number,
  obstacle: AxisAlignedBox,
): boolean =>
  feetY + height > obstacle.min.y && feetY < obstacle.max.y;

export const moveCapsuleInWorld = (
  start: Vec3,
  displacement: Vec3,
  capsuleHeight: number,
  world: SimulationWorld,
  config: MovementConfig,
): { position: Vec3; blockedX: boolean; blockedZ: boolean; groundHeight: number } => {
  const radius = config.capsuleRadiusMeters;
  let x = Math.min(
    world.bounds.max.x - radius,
    Math.max(world.bounds.min.x + radius, start.x + displacement.x),
  );
  let z = start.z;
  let blockedX = x !== start.x + displacement.x;
  let blockedZ = false;

  for (const obstacle of world.obstacles) {
    const candidate = { x, y: start.y, z };
    if (
      overlapsVertical(start.y, capsuleHeight, obstacle) &&
      overlapsHorizontal(candidate, radius, obstacle)
    ) {
      x = start.x;
      blockedX = true;
      break;
    }
  }

  if (world.heightfield) {
    const candidateGround = heightfieldCapsuleGround(world.heightfield, x, z, radius);
    if (
      candidateGround === undefined ||
      candidateGround > start.y + config.maximumStepHeightMeters
    ) {
      x = start.x;
      blockedX = true;
    }
  }

  z = Math.min(
    world.bounds.max.z - radius,
    Math.max(world.bounds.min.z + radius, start.z + displacement.z),
  );
  blockedZ = z !== start.z + displacement.z;

  for (const obstacle of world.obstacles) {
    const candidate = { x, y: start.y, z };
    if (
      overlapsVertical(start.y, capsuleHeight, obstacle) &&
      overlapsHorizontal(candidate, radius, obstacle)
    ) {
      z = start.z;
      blockedZ = true;
      break;
    }
  }


  if (world.heightfield) {
    const candidateGround = heightfieldCapsuleGround(world.heightfield, x, z, radius);
    if (
      candidateGround === undefined ||
      candidateGround > start.y + config.maximumStepHeightMeters
    ) {
      z = start.z;
      blockedZ = true;
    }
  }

  const rawY = start.y + displacement.y;
  const groundHeight = world.heightfield
    ? heightfieldCapsuleGround(world.heightfield, x, z, radius) ?? world.floorHeight
    : world.floorHeight;
  const y = Math.max(groundHeight, rawY);
  return { position: { x, y, z }, blockedX, blockedZ, groundHeight };
};
