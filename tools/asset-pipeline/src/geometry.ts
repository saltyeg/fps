import type { Bounds, MeshChunk } from "./types";

export const flattenNumbers = (value: unknown): number[] => {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) return [];
  return Array.from(value as ArrayLike<unknown>).flatMap((item) =>
    typeof item === "number" ? [item] : flattenNumbers(item),
  );
};

export const zUpToYUp = (positions: ArrayLike<number>, scale: number): Float32Array => {
  const converted = new Float32Array(positions.length);
  for (let index = 0; index < positions.length; index += 3) {
    converted[index] = Number(positions[index]) * scale;
    converted[index + 1] = Number(positions[index + 2]) * scale;
    converted[index + 2] = -Number(positions[index + 1]) * scale;
  }
  return converted;
};

export const calculateNormals = (
  positions: Float32Array,
  indices: Uint32Array,
): Float32Array => {
  const normals = new Float32Array(positions.length);
  for (let index = 0; index < indices.length; index += 3) {
    const a = (indices[index] ?? 0) * 3;
    const b = (indices[index + 1] ?? 0) * 3;
    const c = (indices[index + 2] ?? 0) * 3;
    const abx = (positions[b] ?? 0) - (positions[a] ?? 0);
    const aby = (positions[b + 1] ?? 0) - (positions[a + 1] ?? 0);
    const abz = (positions[b + 2] ?? 0) - (positions[a + 2] ?? 0);
    const acx = (positions[c] ?? 0) - (positions[a] ?? 0);
    const acy = (positions[c + 1] ?? 0) - (positions[a + 1] ?? 0);
    const acz = (positions[c + 2] ?? 0) - (positions[a + 2] ?? 0);
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    for (const offset of [a, b, c]) {
      normals[offset] = (normals[offset] ?? 0) + nx;
      normals[offset + 1] = (normals[offset + 1] ?? 0) + ny;
      normals[offset + 2] = (normals[offset + 2] ?? 0) + nz;
    }
  }
  for (let index = 0; index < normals.length; index += 3) {
    const length = Math.hypot(
      normals[index] ?? 0,
      normals[index + 1] ?? 0,
      normals[index + 2] ?? 0,
    );
    if (length > 0) {
      normals[index] = (normals[index] ?? 0) / length;
      normals[index + 1] = (normals[index + 1] ?? 0) / length;
      normals[index + 2] = (normals[index + 2] ?? 0) / length;
    }
  }
  return normals;
};

export const meshBounds = (meshes: readonly MeshChunk[]): Bounds => {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    for (let index = 0; index < mesh.positions.length; index += 3) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = mesh.positions[index + axis] ?? 0;
        min[axis] = Math.min(min[axis] ?? Infinity, value);
        max[axis] = Math.max(max[axis] ?? -Infinity, value);
      }
    }
  }
  if (!Number.isFinite(min[0])) throw new Error("Imported map contains no vertices");
  return { min, max };
};
