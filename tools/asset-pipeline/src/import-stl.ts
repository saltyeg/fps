import { readFile } from "node:fs/promises";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { calculateNormals, zUpToYUp } from "./geometry";
import type { ImportedMap, MeshChunk } from "./types";

/**
 * STL does not carry a unit declaration. Raw coordinates are therefore treated
 * as model units and `scale` is the measured model-unit-to-meter conversion.
 */
export const importStl = async (path: string, scale = 1): Promise<ImportedMap> => {
  const bytes = await readFile(path);
  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const geometry = new STLLoader().parse(arrayBuffer);
  const position = geometry.getAttribute("position");
  if (!position || position.count === 0 || position.count % 3 !== 0) {
    geometry.dispose();
    throw new Error(`STL ${path} contains no triangle geometry`);
  }

  const positions = zUpToYUp(position.array as ArrayLike<number>, scale);
  const indices = Uint32Array.from(
    { length: position.count },
    (_, vertex) => vertex,
  );
  const mesh: MeshChunk = {
    name: "stl-mesh-0",
    positions,
    indices,
    normals: calculateNormals(positions, indices),
  };
  geometry.dispose();
  return {
    sourceKind: "stl",
    sourceUnit: "unitless model unit",
    sourceToMeters: 1,
    meshes: [mesh],
  };
};
