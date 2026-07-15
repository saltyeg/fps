import { stat } from "node:fs/promises";
import { NodeIO } from "@gltf-transform/core";

export type GlbSummary = Readonly<{
  bytes: number;
  meshCount: number;
  primitiveCount: number;
  vertexCount: number;
  triangleCount: number;
}>;

export const validateGlb = async (path: string): Promise<GlbSummary> => {
  const document = await new NodeIO().read(path);
  const meshes = document.getRoot().listMeshes();
  let primitiveCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh.listPrimitives()) {
      primitiveCount += 1;
      const position = primitive.getAttribute("POSITION");
      const indices = primitive.getIndices();
      if (!position || !indices || indices.getCount() % 3 !== 0) {
        throw new Error(`${path} contains a malformed triangle primitive`);
      }
      vertexCount += position.getCount();
      triangleCount += indices.getCount() / 3;
    }
  }
  if (meshes.length === 0 || triangleCount === 0) throw new Error(`${path} has no triangles`);
  return {
    bytes: (await stat(path)).size,
    meshCount: meshes.length,
    primitiveCount,
    vertexCount,
    triangleCount,
  };
};
