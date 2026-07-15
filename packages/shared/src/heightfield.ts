import type { CollisionHeightfield } from "./types";

const MAGIC = "FPSH";
const VERSION = 1;
const HEADER_BYTES = 40;

export const encodeCollisionHeightfield = (
  heightfield: CollisionHeightfield,
): Uint8Array => {
  if (
    heightfield.columns <= 0 ||
    heightfield.rows <= 0 ||
    heightfield.heights.length !== heightfield.columns * heightfield.rows
  ) {
    throw new Error("Invalid collision heightfield dimensions");
  }
  const bytes = new Uint8Array(HEADER_BYTES + heightfield.heights.length * 4);
  bytes.set(new TextEncoder().encode(MAGIC), 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, heightfield.columns, true);
  view.setUint32(12, heightfield.rows, true);
  view.setFloat64(16, heightfield.cellSize, true);
  view.setFloat64(24, heightfield.originX, true);
  view.setFloat64(32, heightfield.originZ, true);
  for (let index = 0; index < heightfield.heights.length; index += 1) {
    view.setFloat32(HEADER_BYTES + index * 4, heightfield.heights[index]!, true);
  }
  return bytes;
};

export const decodeCollisionHeightfield = (
  source: ArrayBuffer | ArrayBufferView,
): CollisionHeightfield => {
  const bytes = source instanceof ArrayBuffer
    ? new Uint8Array(source)
    : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  if (bytes.byteLength < HEADER_BYTES) throw new Error("Collision heightfield is truncated");
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) {
    throw new Error("Collision heightfield has an invalid magic value");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== VERSION) {
    throw new Error("Unsupported collision heightfield version");
  }
  const columns = view.getUint32(8, true);
  const rows = view.getUint32(12, true);
  const count = columns * rows;
  if (columns === 0 || rows === 0 || HEADER_BYTES + count * 4 !== bytes.byteLength) {
    throw new Error("Collision heightfield dimensions do not match its byte length");
  }
  const heights = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    heights[index] = view.getFloat32(HEADER_BYTES + index * 4, true);
  }
  return {
    columns,
    rows,
    cellSize: view.getFloat64(16, true),
    originX: view.getFloat64(24, true),
    originZ: view.getFloat64(32, true),
    heights,
  };
};

export const heightfieldHeightAt = (
  heightfield: CollisionHeightfield,
  x: number,
  z: number,
): number | undefined => {
  const column = Math.floor((x - heightfield.originX) / heightfield.cellSize);
  const row = Math.floor((z - heightfield.originZ) / heightfield.cellSize);
  if (column < 0 || row < 0 || column >= heightfield.columns || row >= heightfield.rows) {
    return undefined;
  }
  const value = heightfield.heights[row * heightfield.columns + column];
  return value === undefined || !Number.isFinite(value) ? undefined : value;
};

export const heightfieldCapsuleGround = (
  heightfield: CollisionHeightfield,
  x: number,
  z: number,
  radius: number,
): number | undefined => {
  const diagonal = radius / Math.SQRT2;
  const samples = [
    [0, 0],
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
    [diagonal, diagonal],
    [diagonal, -diagonal],
    [-diagonal, diagonal],
    [-diagonal, -diagonal],
  ] as const;
  let maximum = -Infinity;
  for (const [offsetX, offsetZ] of samples) {
    const height = heightfieldHeightAt(heightfield, x + offsetX, z + offsetZ);
    if (height === undefined) return undefined;
    maximum = Math.max(maximum, height);
  }
  return maximum;
};
