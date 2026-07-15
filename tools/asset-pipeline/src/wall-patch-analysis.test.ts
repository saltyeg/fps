import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeWallPatches, type WallPatch } from "./wall-patch-analysis";

const rectangle = (minimumX: number, minimumY: number, maximumX: number, maximumY: number) => [
  minimumX, minimumY, 0,
  maximumX, minimumY, 0,
  maximumX, maximumY, 0,
  minimumX, minimumY, 0,
  maximumX, maximumY, 0,
  minimumX, maximumY, 0,
];

const perpendicularRectangle = (
  minimumZ: number,
  minimumY: number,
  maximumZ: number,
  maximumY: number,
) => [
  0, minimumY, minimumZ,
  0, minimumY, maximumZ,
  0, maximumY, maximumZ,
  0, minimumY, minimumZ,
  0, maximumY, maximumZ,
  0, maximumY, minimumZ,
];

const floorRectangle = (maximumX: number, maximumZ: number) => [
  0, 0, 0,
  maximumX, 0, maximumZ,
  maximumX, 0, 0,
  0, 0, 0,
  0, 0, maximumZ,
  maximumX, 0, maximumZ,
];

const writeWallGlb = async (
  path: string,
  values: readonly number[] = rectangle(0, 0, 4, 3),
  translation: readonly [number, number, number] = [10, 2, -3],
): Promise<void> => {
  const document = new Document();
  const buffer = document.createBuffer("buffer");
  const positions = document
    .createAccessor("positions")
    .setType(Accessor.Type.VEC3!)
    .setArray(new Float32Array(values) as Float32Array<ArrayBuffer>)
    .setBuffer(buffer);
  const indices = document
    .createAccessor("indices")
    .setType(Accessor.Type.SCALAR!)
    .setArray(new Uint32Array(Array.from(
      { length: values.length / 3 },
      (_, index) => index,
    )) as Uint32Array<ArrayBuffer>)
    .setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute("POSITION", positions)
    .setIndices(indices);
  const mesh = document.createMesh("wall").addPrimitive(primitive);
  const node = document.createNode("translated-wall").setMesh(mesh).setTranslation([...translation]);
  document.createScene("map").addChild(node);
  await new NodeIO().write(path, document);
};

const occupies = (patch: WallPatch, horizontalMeters: number, verticalMeters: number): boolean => {
  const column = Math.floor(horizontalMeters / patch.occupancy.cellSizeMeters);
  const row = Math.floor(verticalMeters / patch.occupancy.cellSizeMeters);
  return patch.occupancy.filledCellRuns.some(([candidateRow, start, length]) =>
    candidateRow === row && column >= start && column < start + length);
};

describe("wall patch analysis", () => {
  it("merges a transformed de-indexed rectangle into one world-space wall patch", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wall-patch-analysis-"));
    const glbPath = join(directory, "wall.glb");
    await writeWallGlb(glbPath);

    const analysis = await analyzeWallPatches(glbPath, {
      minimumWidthMeters: 0.5,
      minimumHeightMeters: 0.5,
      minimumAreaSquareMeters: 0.25,
    });

    expect(analysis.coordinateSystem).toBe("right-handed-y-up");
    expect(analysis.linearUnit).toBe("meter");
    expect(analysis.patches).toHaveLength(1);
    expect(analysis.patches[0]).toMatchObject({
      triangleCount: 2,
      widthMeters: 4,
      heightMeters: 3,
      surfaceAreaSquareMeters: 12,
      occupancyRatio: 1,
      centerMeters: [12, 3.5, -3],
      normal: [0, 0, 1],
    });
  });

  it("preserves a doorway opening in the patch occupancy grid", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wall-patch-analysis-"));
    const glbPath = join(directory, "doorway.glb");
    await writeWallGlb(glbPath, [
      ...rectangle(0, 0, 3, 2),
      ...rectangle(0, 2, 3, 4),
      ...rectangle(3, 2, 5, 4),
      ...rectangle(5, 2, 8, 4),
      ...rectangle(5, 0, 8, 2),
    ], [0, 0, 0]);

    const analysis = await analyzeWallPatches(glbPath, {
      minimumWidthMeters: 0.5,
      minimumHeightMeters: 0.5,
      minimumAreaSquareMeters: 0.25,
      occupancyCellSizeMeters: 0.1,
    });

    expect(analysis.patches).toHaveLength(1);
    const patch = analysis.patches[0]!;
    expect(patch.occupancyRatio).toBe(0.875);
    expect(occupies(patch, 4, 1)).toBe(false);
    expect(occupies(patch, 4, 3)).toBe(true);
  });

  it("separates perpendicular walls and rejects horizontal floor triangles", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wall-patch-analysis-"));
    const glbPath = join(directory, "corner.glb");
    await writeWallGlb(glbPath, [
      ...rectangle(0, 0, 4, 3),
      ...perpendicularRectangle(0, 0, 4, 3),
      ...floorRectangle(4, 4),
    ], [0, 0, 0]);

    const analysis = await analyzeWallPatches(glbPath, {
      minimumWidthMeters: 0.5,
      minimumHeightMeters: 0.5,
      minimumAreaSquareMeters: 0.25,
    });

    expect(analysis.statistics).toMatchObject({
      triangleCount: 6,
      verticalTriangleCount: 4,
    });
    expect(analysis.patches).toHaveLength(2);
    expect(new Set(analysis.patches.map((patch) => patch.normal.join(",")))).toEqual(
      new Set(["0,0,1", "-1,0,0"]),
    );
  });

  it("keeps patch identifiers stable when source triangle order changes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wall-patch-analysis-"));
    const firstPath = join(directory, "first.glb");
    const secondPath = join(directory, "second.glb");
    const values = rectangle(0, 0, 4, 3);
    await writeWallGlb(firstPath, values, [0, 0, 0]);
    await writeWallGlb(secondPath, [...values.slice(9), ...values.slice(0, 9)], [0, 0, 0]);

    const options = {
      minimumWidthMeters: 0.5,
      minimumHeightMeters: 0.5,
      minimumAreaSquareMeters: 0.25,
    };
    const [first, second] = await Promise.all([
      analyzeWallPatches(firstPath, options),
      analyzeWallPatches(secondPath, options),
    ]);

    expect(first.patches[0]?.id).toBe(second.patches[0]?.id);
  });
});
