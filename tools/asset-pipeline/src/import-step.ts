import { readFile } from "node:fs/promises";
import occtImport from "occt-import-js";
import { calculateNormals, flattenNumbers, zUpToYUp } from "./geometry";
import type { ImportedMap, MeshChunk, Rgb } from "./types";

type OcctMesh = {
  name?: string;
  color?: number[];
  attributes?: { position?: { array?: unknown }; normal?: { array?: unknown } };
  index?: { array?: unknown };
};

type OcctResult = { success?: boolean; meshes?: OcctMesh[] };

export const importStep = async (path: string, scale = 1): Promise<ImportedMap> => {
  const bytes = await readFile(path);
  const occt = await occtImport();
  const result = occt.ReadStepFile(bytes, {
    linearUnit: "meter",
    linearDeflectionType: "bounding_box_ratio",
    linearDeflection: 0.001,
    angularDeflection: 0.5,
  }) as OcctResult;
  if (!result.success) throw new Error(`OpenCascade could not tessellate ${path}`);

  const meshes: MeshChunk[] = (result.meshes ?? []).map((mesh, index) => {
    const positions = zUpToYUp(flattenNumbers(mesh.attributes?.position?.array), scale);
    const indices = Uint32Array.from(flattenNumbers(mesh.index?.array));
    if (positions.length === 0 || indices.length === 0) {
      throw new Error(`STEP mesh ${index} has no triangle geometry`);
    }
    const color = mesh.color?.slice(0, 3) as Rgb | undefined;
    return {
      name: mesh.name || `step-mesh-${index}`,
      positions,
      indices,
      normals: calculateNormals(positions, indices),
      ...(color ? { color } : {}),
    };
  });
  if (meshes.length === 0) throw new Error("STEP import produced no meshes");
  return {
    sourceKind: "step",
    sourceUnit: "STEP document unit",
    sourceToMeters: 1,
    meshes,
  };
};
