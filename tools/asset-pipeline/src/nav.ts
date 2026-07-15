import { writeFile } from "node:fs/promises";
import { exportNavMesh, init } from "recast-navigation";
import { generateSoloNavMesh } from "recast-navigation/generators";
import type { MeshChunk } from "./types";

export const writeNavMesh = async (path: string, meshes: readonly MeshChunk[]): Promise<number> => {
  const positions: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;
  for (const mesh of meshes) {
    // Avoid spreading production meshes: V8's argument limit is far below the
    // vertex count of a detailed CAD/STL map.
    for (const coordinate of mesh.positions) positions.push(coordinate);
    for (const index of mesh.indices) indices.push(index + vertexOffset);
    vertexOffset += mesh.positions.length / 3;
  }
  await init();
  const result = generateSoloNavMesh(positions, indices, {
    cs: 0.2,
    ch: 0.1,
    walkableSlopeAngle: 45,
    walkableHeight: 18,
    walkableClimb: 4,
    walkableRadius: 2,
    maxEdgeLen: 60,
    maxSimplificationError: 1.3,
    minRegionArea: 0,
    mergeRegionArea: 0,
    maxVertsPerPoly: 6,
    detailSampleDist: 1.2,
    detailSampleMaxError: 1,
  });
  if (!result.success) throw new Error(`Recast failed: ${result.error}`);
  const data = exportNavMesh(result.navMesh);
  result.navMesh.destroy();
  await writeFile(path, data);
  return data.byteLength;
};
