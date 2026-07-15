import type { Document } from "@gltf-transform/core";

export type LightmapContinuity = Readonly<{
  sharedEdges: number;
  continuousEdges: number;
  continuity: number;
  uvTriangleArea: number;
}>;

export const MIN_LIGHTMAP_UV_CONTINUITY = 0.5;
export const MIN_LIGHTMAP_UV_AREA = 0.01;
export const MAX_LIGHTMAP_UV_AREA = 2;

const positionKey = (values: readonly number[]): string =>
  values.map((value) => Math.round(value * 100_000)).join(",");

export const measureLightmapContinuity = (document: Document): LightmapContinuity => {
  let sharedEdges = 0;
  let continuousEdges = 0;
  let uvTriangleArea = 0;

  for (const primitive of document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    const positions = primitive.getAttribute("POSITION");
    const lightmapUvs = primitive.getAttribute("TEXCOORD_1");
    const indices = primitive.getIndices();
    if (!positions || !lightmapUvs || !indices) continue;

    type Edge = Readonly<{ uvByPosition: ReadonlyMap<string, readonly [number, number]> }>;
    const edges = new Map<string, Edge[]>();
    const position = [0, 0, 0];
    const uv = [0, 0];
    const vertex = (index: number) => {
      positions.getElement(index, position);
      lightmapUvs.getElement(index, uv);
      return { position: positionKey(position), uv: [uv[0]!, uv[1]!] as const };
    };

    for (let offset = 0; offset < indices.getCount(); offset += 3) {
      const triangle = [0, 1, 2].map((corner) => vertex(indices.getScalar(offset + corner)));
      const [a, b, c] = triangle;
      uvTriangleArea += Math.abs(
        (b!.uv[0] - a!.uv[0]) * (c!.uv[1] - a!.uv[1])
        - (b!.uv[1] - a!.uv[1]) * (c!.uv[0] - a!.uv[0]),
      ) / 2;
      for (const [left, right] of [[0, 1], [1, 2], [2, 0]] as const) {
        const a = triangle[left]!;
        const b = triangle[right]!;
        if (a.position === b.position) continue;
        const key = [a.position, b.position].sort().join("|");
        const list = edges.get(key) ?? [];
        list.push({ uvByPosition: new Map([[a.position, a.uv], [b.position, b.uv]]) });
        edges.set(key, list);
      }
    }

    for (const occurrences of edges.values()) {
      if (occurrences.length !== 2) continue;
      sharedEdges += 1;
      const [left, right] = occurrences;
      const continuous = [...left!.uvByPosition].every(([key, leftUv]) => {
        const rightUv = right!.uvByPosition.get(key);
        return rightUv
          && Math.abs(leftUv[0] - rightUv[0]) < 0.00001
          && Math.abs(leftUv[1] - rightUv[1]) < 0.00001;
      });
      if (continuous) continuousEdges += 1;
    }
  }

  return {
    sharedEdges,
    continuousEdges,
    continuity: sharedEdges === 0 ? 0 : continuousEdges / sharedEdges,
    uvTriangleArea,
  };
};
