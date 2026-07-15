import { describe, expect, it } from "vitest";
import { DEFAULT_MOVEMENT_CONFIG } from "./config";
import {
  decodeCollisionHeightfield,
  encodeCollisionHeightfield,
  heightfieldHeightAt,
} from "./heightfield";
import type { CollisionHeightfield, SimulationWorld } from "./types";
import { moveCapsuleInWorld } from "./world";

const field = (wallHeight: number): CollisionHeightfield => ({
  originX: 0,
  originZ: 0,
  cellSize: 1,
  columns: 10,
  rows: 6,
  heights: Float32Array.from({ length: 60 }, (_, index) =>
    index % 10 >= 5 ? wallHeight : 0,
  ),
});

const world = (heightfield: CollisionHeightfield): SimulationWorld => ({
  floorHeight: 0,
  bounds: {
    min: { x: 0, y: -4, z: 0 },
    max: { x: 10, y: 8, z: 6 },
  },
  obstacles: [],
  bombSites: [],
  ropes: [],
  heightfield,
});

describe("deterministic collision heightfield", () => {
  it("round-trips through its portable binary format", () => {
    const original = field(2);
    const decoded = decodeCollisionHeightfield(encodeCollisionHeightfield(original));
    expect(decoded.columns).toBe(10);
    expect(decoded.rows).toBe(6);
    expect(heightfieldHeightAt(decoded, 5.5, 2.5)).toBe(2);
    expect([...decoded.heights]).toEqual([...original.heights]);
  });

  it("blocks a capsule from entering a wall-height step", () => {
    const movement = moveCapsuleInWorld(
      { x: 3.5, y: 0, z: 2.5 },
      { x: 2, y: 0, z: 0 },
      1.8,
      world(field(2)),
      DEFAULT_MOVEMENT_CONFIG,
    );
    expect(movement.blockedX).toBe(true);
    expect(movement.position.x).toBe(3.5);
  });

  it("allows a capsule to step onto low geometry", () => {
    const movement = moveCapsuleInWorld(
      { x: 3.5, y: 0, z: 2.5 },
      { x: 2, y: 0, z: 0 },
      1.8,
      world(field(0.3)),
      DEFAULT_MOVEMENT_CONFIG,
    );
    expect(movement.blockedX).toBe(false);
    expect(movement.position.x).toBe(5.5);
    expect(movement.position.y).toBeCloseTo(0.3, 5);
    expect(movement.position.z).toBe(2.5);
  });
});
