import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import type { MeshChunk } from "./types";

export const writeGlb = async (
  path: string,
  meshes: readonly MeshChunk[],
  kind: "visual" | "collision",
): Promise<void> => {
  const document = new Document();
  const buffer = document.createBuffer("map-buffer");
  const scene = document.createScene("map");

  for (const [index, chunk] of meshes.entries()) {
    const position = document
      .createAccessor(`${chunk.name}-position`)
      .setType(Accessor.Type.VEC3!)
      .setArray(new Float32Array(chunk.positions) as Float32Array<ArrayBuffer>)
      .setBuffer(buffer);
    const indices = document
      .createAccessor(`${chunk.name}-indices`)
      .setType(Accessor.Type.SCALAR!)
      .setArray(new Uint32Array(chunk.indices) as Uint32Array<ArrayBuffer>)
      .setBuffer(buffer);
    const primitive = document
      .createPrimitive()
      .setAttribute("POSITION", position)
      .setIndices(indices);

    if (kind === "visual" && chunk.normals) {
      primitive.setAttribute(
        "NORMAL",
        document
          .createAccessor(`${chunk.name}-normal`)
          .setType(Accessor.Type.VEC3!)
          .setArray(new Float32Array(chunk.normals) as Float32Array<ArrayBuffer>)
          .setBuffer(buffer),
      );
      const [red, green, blue] = chunk.color ?? [0.42, 0.47, 0.48];
      primitive.setMaterial(
        document
          .createMaterial(`${chunk.name}-material`)
          .setBaseColorFactor([red, green, blue, 1])
          .setMetallicFactor(0.05)
          .setRoughnessFactor(0.82),
      );
    }

    const mesh = document.createMesh(chunk.name).addPrimitive(primitive);
    const node = document
      .createNode(chunk.name)
      .setMesh(mesh)
      .setExtras({ mapGeometry: kind, surface: "default", sourceMeshIndex: index });
    scene.addChild(node);
  }

  await new NodeIO().write(path, document);
};
