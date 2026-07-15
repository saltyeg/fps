import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { DOMParser } from "linkedom";
import { Mesh, type Material } from "three";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { calculateNormals } from "./geometry";
import type { ImportedMap, MeshChunk, Rgb } from "./types";

const UNIT_TO_METERS: Readonly<Record<string, number>> = Object.freeze({
  micron: 0.000001,
  millimeter: 0.001,
  centimeter: 0.01,
  inch: 0.0254,
  foot: 0.3048,
  meter: 1,
});

const declaredUnit = (bytes: Uint8Array): string => {
  const archive = unzipSync(bytes);
  const modelEntry = Object.entries(archive).find(([name]) => /^3D\/[^/]+\.model$/i.test(name));
  if (!modelEntry) throw new Error("3MF archive has no root 3D model");
  const document = new DOMParser().parseFromString(
    new TextDecoder().decode(modelEntry[1]),
    "text/xml",
  );
  return document.querySelector("model")?.getAttribute("unit") ?? "millimeter";
};

const materialColor = (material: Material | Material[]): Rgb | undefined => {
  const candidate = Array.isArray(material) ? material[0] : material;
  if (!candidate || !("color" in candidate)) return undefined;
  const color = candidate.color as { r: number; g: number; b: number };
  return [color.r, color.g, color.b];
};

export const import3mf = async (path: string, scale = 1): Promise<ImportedMap> => {
  const bytes = new Uint8Array(await readFile(path));
  const unit = declaredUnit(bytes).toLowerCase();
  const unitScale = UNIT_TO_METERS[unit];
  if (unitScale === undefined) throw new Error(`Unsupported 3MF unit: ${unit}`);

  // ThreeMFLoader is browser-oriented but its parser is deterministic in Node once
  // a standards-compliant DOMParser is supplied.
  (globalThis as unknown as { DOMParser: typeof DOMParser }).DOMParser = DOMParser;
  const arrayBuffer = bytes.slice().buffer;
  const root = new ThreeMFLoader().parse(arrayBuffer);
  root.scale.setScalar(unitScale * scale);
  root.rotation.x = -Math.PI / 2;
  root.updateMatrixWorld(true);

  const meshes: MeshChunk[] = [];
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const position = geometry.getAttribute("position");
    if (!position) return;
    const positions = Float32Array.from(position.array as ArrayLike<number>);
    const index = geometry.getIndex();
    const indices = index
      ? Uint32Array.from(index.array as ArrayLike<number>)
      : Uint32Array.from({ length: position.count }, (_, vertex) => vertex);
    const color = materialColor(object.material);
    meshes.push({
      name: object.name || `3mf-mesh-${meshes.length}`,
      positions,
      indices,
      normals: calculateNormals(positions, indices),
      ...(color ? { color } : {}),
    });
    geometry.dispose();
  });
  if (meshes.length === 0) throw new Error("3MF import produced no meshes");
  return {
    sourceKind: "3mf",
    sourceUnit: unit,
    sourceToMeters: unitScale,
    meshes,
  };
};
