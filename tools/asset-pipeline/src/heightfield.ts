import { writeFile } from "node:fs/promises";
import {
  encodeCollisionHeightfield,
  type CollisionHeightfield,
} from "@fps/shared";
import { meshBounds } from "./geometry";
import type { MeshChunk } from "./types";

const barycentric = (
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): readonly [number, number, number] | undefined => {
  const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(denominator) < 1e-9) return undefined;
  const a = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / denominator;
  const b = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / denominator;
  return [a, b, 1 - a - b];
};

const inside = (weights: readonly [number, number, number]): boolean =>
  weights[0] >= -1e-6 && weights[1] >= -1e-6 && weights[2] >= -1e-6;

export const rasterizeCollisionHeightfield = (
  meshes: readonly MeshChunk[],
  cellSize = 0.2,
): CollisionHeightfield => {
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    throw new Error("Collision heightfield cell size must be positive");
  }
  const bounds = meshBounds(meshes);
  const originX = bounds.min[0];
  const originZ = bounds.min[2];
  const columns = Math.max(1, Math.ceil((bounds.max[0] - originX) / cellSize));
  const rows = Math.max(1, Math.ceil((bounds.max[2] - originZ) / cellSize));
  const heights = new Float32Array(columns * rows);
  heights.fill(Number.NaN);
  const sampleOffsets = [
    [0, 0],
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ] as const;

  for (const mesh of meshes) {
    for (let triangle = 0; triangle < mesh.indices.length; triangle += 3) {
      const ai = (mesh.indices[triangle] ?? 0) * 3;
      const bi = (mesh.indices[triangle + 1] ?? 0) * 3;
      const ci = (mesh.indices[triangle + 2] ?? 0) * 3;
      const ax = mesh.positions[ai] ?? 0;
      const ay = mesh.positions[ai + 1] ?? 0;
      const az = mesh.positions[ai + 2] ?? 0;
      const bx = mesh.positions[bi] ?? 0;
      const by = mesh.positions[bi + 1] ?? 0;
      const bz = mesh.positions[bi + 2] ?? 0;
      const cx = mesh.positions[ci] ?? 0;
      const cy = mesh.positions[ci + 1] ?? 0;
      const cz = mesh.positions[ci + 2] ?? 0;
      const abx = bx - ax;
      const aby = by - ay;
      const abz = bz - az;
      const acx = cx - ax;
      const acy = cy - ay;
      const acz = cz - az;
      const crossX = aby * acz - abz * acy;
      const crossY = abz * acx - abx * acz;
      const crossZ = abx * acy - aby * acx;
      const normalLength = Math.hypot(crossX, crossY, crossZ);
      // Match Recast's 45-degree walkable-slope rule and discard vertical CAD
      // bevels whose tiny XZ projection would otherwise extrapolate badly.
      if (normalLength <= 1e-8 || crossY / normalLength < Math.SQRT1_2) continue;

      const minimumColumn = Math.max(
        0,
        Math.floor((Math.min(ax, bx, cx) - originX) / cellSize) - 1,
      );
      const maximumColumn = Math.min(
        columns - 1,
        Math.floor((Math.max(ax, bx, cx) - originX) / cellSize) + 1,
      );
      const minimumRow = Math.max(
        0,
        Math.floor((Math.min(az, bz, cz) - originZ) / cellSize) - 1,
      );
      const maximumRow = Math.min(
        rows - 1,
        Math.floor((Math.max(az, bz, cz) - originZ) / cellSize) + 1,
      );

      for (let row = minimumRow; row <= maximumRow; row += 1) {
        for (let column = minimumColumn; column <= maximumColumn; column += 1) {
          const centerX = originX + (column + 0.5) * cellSize;
          const centerZ = originZ + (row + 0.5) * cellSize;
          let covered = false;
          for (const [offsetX, offsetZ] of sampleOffsets) {
            const weights = barycentric(
              centerX + offsetX * cellSize,
              centerZ + offsetZ * cellSize,
              ax,
              az,
              bx,
              bz,
              cx,
              cz,
            );
            if (weights && inside(weights)) {
              covered = true;
              break;
            }
          }
          if (!covered) continue;
          const weights = barycentric(centerX, centerZ, ax, az, bx, bz, cx, cz);
          if (!weights) continue;
          const height = weights[0] * ay + weights[1] * by + weights[2] * cy;
          const index = row * columns + column;
          const existing = heights[index];
          if (existing === undefined || !Number.isFinite(existing) || height > existing) {
            heights[index] = height;
          }
        }
      }
    }
  }
  if (!heights.some(Number.isFinite)) {
    throw new Error("Collision heightfield contains no upward-facing walkable geometry");
  }
  return { originX, originZ, cellSize, columns, rows, heights };
};

export const writeCollisionHeightfield = async (
  path: string,
  meshes: readonly MeshChunk[],
  cellSize = 0.2,
): Promise<CollisionHeightfield> => {
  const heightfield = rasterizeCollisionHeightfield(meshes, cellSize);
  await writeFile(path, encodeCollisionHeightfield(heightfield));
  return heightfield;
};
