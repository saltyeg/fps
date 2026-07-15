import { NodeIO, type Node } from "@gltf-transform/core";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

type Vec3 = readonly [number, number, number];

export type WallPatchAnalysisOptions = Readonly<{
  weldToleranceMeters: number;
  verticalToleranceDegrees: number;
  coplanarNormalToleranceDegrees: number;
  coplanarDistanceToleranceMeters: number;
  minimumWidthMeters: number;
  minimumHeightMeters: number;
  minimumAreaSquareMeters: number;
  occupancyCellSizeMeters: number;
}>;

export type WallPatchOccupancy = Readonly<{
  cellSizeMeters: number;
  columns: number;
  rows: number;
  filledCellRuns: readonly (readonly [row: number, startColumn: number, length: number])[];
}>;

export type WallPatch = Readonly<{
  id: string;
  nodeName: string;
  primitiveIndex: number;
  materialName: string | null;
  triangleCount: number;
  originMeters: Vec3;
  centerMeters: Vec3;
  normal: Vec3;
  horizontalAxis: Vec3;
  verticalAxis: Vec3;
  widthMeters: number;
  heightMeters: number;
  surfaceAreaSquareMeters: number;
  occupancyRatio: number;
  occupancy: WallPatchOccupancy;
}>;

export type WallPatchAnalysis = Readonly<{
  schemaVersion: 1;
  source: Readonly<{
    file: string;
    sha256: string;
  }>;
  coordinateSystem: "right-handed-y-up";
  linearUnit: "meter";
  options: WallPatchAnalysisOptions;
  statistics: Readonly<{
    triangleCount: number;
    verticalTriangleCount: number;
    degenerateTriangleCount: number;
    coplanarComponentCount: number;
    rejectedSmallComponentCount: number;
  }>;
  patches: readonly WallPatch[];
}>;

const DEFAULT_OPTIONS: WallPatchAnalysisOptions = {
  weldToleranceMeters: 0.0001,
  verticalToleranceDegrees: 5,
  coplanarNormalToleranceDegrees: 1,
  coplanarDistanceToleranceMeters: 0.02,
  minimumWidthMeters: 0.75,
  minimumHeightMeters: 1,
  minimumAreaSquareMeters: 1,
  occupancyCellSizeMeters: 0.1,
};

type Triangle = Readonly<{
  index: number;
  nodeName: string;
  primitiveIndex: number;
  materialName: string | null;
  surfaceKey: string;
  points: readonly [Vec3, Vec3, Vec3];
  normal: Vec3;
  planeDistance: number;
  area: number;
  weldedVertexKeys: readonly [string, string, string];
}>;

const finitePositive = (value: number, name: string): number => {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be positive`);
  return value;
};

const resolveOptions = (
  options: Partial<WallPatchAnalysisOptions>,
): WallPatchAnalysisOptions => ({
  weldToleranceMeters: finitePositive(
    options.weldToleranceMeters ?? DEFAULT_OPTIONS.weldToleranceMeters,
    "weldToleranceMeters",
  ),
  verticalToleranceDegrees: finitePositive(
    options.verticalToleranceDegrees ?? DEFAULT_OPTIONS.verticalToleranceDegrees,
    "verticalToleranceDegrees",
  ),
  coplanarNormalToleranceDegrees: finitePositive(
    options.coplanarNormalToleranceDegrees ?? DEFAULT_OPTIONS.coplanarNormalToleranceDegrees,
    "coplanarNormalToleranceDegrees",
  ),
  coplanarDistanceToleranceMeters: finitePositive(
    options.coplanarDistanceToleranceMeters ?? DEFAULT_OPTIONS.coplanarDistanceToleranceMeters,
    "coplanarDistanceToleranceMeters",
  ),
  minimumWidthMeters: finitePositive(
    options.minimumWidthMeters ?? DEFAULT_OPTIONS.minimumWidthMeters,
    "minimumWidthMeters",
  ),
  minimumHeightMeters: finitePositive(
    options.minimumHeightMeters ?? DEFAULT_OPTIONS.minimumHeightMeters,
    "minimumHeightMeters",
  ),
  minimumAreaSquareMeters: finitePositive(
    options.minimumAreaSquareMeters ?? DEFAULT_OPTIONS.minimumAreaSquareMeters,
    "minimumAreaSquareMeters",
  ),
  occupancyCellSizeMeters: finitePositive(
    options.occupancyCellSizeMeters ?? DEFAULT_OPTIONS.occupancyCellSizeMeters,
    "occupancyCellSizeMeters",
  ),
});

const subtract = (left: Vec3, right: Vec3): Vec3 => [
  left[0] - right[0],
  left[1] - right[1],
  left[2] - right[2],
];

const cross = (left: Vec3, right: Vec3): Vec3 => [
  left[1] * right[2] - left[2] * right[1],
  left[2] * right[0] - left[0] * right[2],
  left[0] * right[1] - left[1] * right[0],
];

const dot = (left: Vec3, right: Vec3): number =>
  left[0] * right[0] + left[1] * right[1] + left[2] * right[2];

const multiply = (vector: Vec3, scalar: number): Vec3 => [
  vector[0] * scalar,
  vector[1] * scalar,
  vector[2] * scalar,
];

const add = (...vectors: readonly Vec3[]): Vec3 => vectors.reduce<Vec3>(
  (sum, vector) => [sum[0] + vector[0], sum[1] + vector[1], sum[2] + vector[2]],
  [0, 0, 0],
);

const normalize = (vector: Vec3): Vec3 => {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (length <= 1e-12) throw new Error("Cannot normalize a zero-length vector");
  return [vector[0] / length, vector[1] / length, vector[2] / length];
};

const transformPoint = (matrix: readonly number[], point: Vec3): Vec3 => [
  (matrix[0] ?? 0) * point[0]
    + (matrix[4] ?? 0) * point[1]
    + (matrix[8] ?? 0) * point[2]
    + (matrix[12] ?? 0),
  (matrix[1] ?? 0) * point[0]
    + (matrix[5] ?? 0) * point[1]
    + (matrix[9] ?? 0) * point[2]
    + (matrix[13] ?? 0),
  (matrix[2] ?? 0) * point[0]
    + (matrix[6] ?? 0) * point[1]
    + (matrix[10] ?? 0) * point[2]
    + (matrix[14] ?? 0),
];

const rounded = (value: number): number => {
  const result = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(result, -0) ? 0 : result;
};

const roundedVector = (vector: Vec3): Vec3 => [
  rounded(vector[0]),
  rounded(vector[1]),
  rounded(vector[2]),
];

const weldedKey = (point: Vec3, tolerance: number): string => point
  .map((part) => Math.round(part / tolerance))
  .join(",");

const edgeKey = (left: string, right: string): string =>
  left < right ? `${left}|${right}` : `${right}|${left}`;

const nodeTriangles = (
  node: Node,
  options: WallPatchAnalysisOptions,
  firstTriangleIndex: number,
): { triangles: Triangle[]; triangleCount: number; degenerateTriangleCount: number } => {
  const mesh = node.getMesh();
  if (!mesh) return { triangles: [], triangleCount: 0, degenerateTriangleCount: 0 };
  const worldMatrix = node.getWorldMatrix();
  const verticalNormalLimit = Math.sin(options.verticalToleranceDegrees * Math.PI / 180);
  const triangles: Triangle[] = [];
  let triangleCount = 0;
  let degenerateTriangleCount = 0;
  for (const [primitiveIndex, primitive] of mesh.listPrimitives().entries()) {
    if (primitive.getMode() !== 4) continue;
    const position = primitive.getAttribute("POSITION");
    if (!position) continue;
    const positionArray = position.getArray();
    if (!positionArray) continue;
    const indexArray = primitive.getIndices()?.getArray();
    const elementCount = indexArray?.length ?? position.getCount();
    const materialName = primitive.getMaterial()?.getName() || null;
    for (let element = 0; element + 2 < elementCount; element += 3) {
      triangleCount += 1;
      const vertexIndices = [0, 1, 2].map((offset) =>
        Number(indexArray?.[element + offset] ?? element + offset));
      const points = vertexIndices.map((vertexIndex): Vec3 => {
        const start = vertexIndex * 3;
        return transformPoint(worldMatrix, [
          Number(positionArray[start] ?? 0),
          Number(positionArray[start + 1] ?? 0),
          Number(positionArray[start + 2] ?? 0),
        ]);
      }) as unknown as readonly [Vec3, Vec3, Vec3];
      const areaVector = cross(subtract(points[1], points[0]), subtract(points[2], points[0]));
      const areaVectorLength = Math.hypot(areaVector[0], areaVector[1], areaVector[2]);
      if (areaVectorLength <= 1e-8) {
        degenerateTriangleCount += 1;
        continue;
      }
      const normal = multiply(areaVector, 1 / areaVectorLength);
      if (Math.abs(normal[1]) > verticalNormalLimit) continue;
      const index = firstTriangleIndex + triangles.length;
      triangles.push({
        index,
        nodeName: node.getName() || `node-${firstTriangleIndex}`,
        primitiveIndex,
        materialName,
        surfaceKey: `${node.getName()}\u0000${primitiveIndex}\u0000${materialName ?? ""}`,
        points,
        normal,
        planeDistance: dot(normal, points[0]),
        area: areaVectorLength / 2,
        weldedVertexKeys: points.map((point) => weldedKey(
          point,
          options.weldToleranceMeters,
        )) as unknown as readonly [string, string, string],
      });
    }
  }
  return { triangles, triangleCount, degenerateTriangleCount };
};

const visitNodes = (rootNodes: readonly Node[]): Node[] => {
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    nodes.push(node);
    for (const child of node.listChildren()) visit(child);
  };
  for (const root of rootNodes) visit(root);
  return nodes;
};

type Point2 = readonly [number, number];

const signedDoubleArea = (point: Point2, left: Point2, right: Point2): number =>
  (point[0] - right[0]) * (left[1] - right[1])
    - (left[0] - right[0]) * (point[1] - right[1]);

const pointInTriangle = (
  point: Point2,
  triangle: readonly [Point2, Point2, Point2],
): boolean => {
  const first = signedDoubleArea(point, triangle[0], triangle[1]);
  const second = signedDoubleArea(point, triangle[1], triangle[2]);
  const third = signedDoubleArea(point, triangle[2], triangle[0]);
  const hasNegative = first < -1e-9 || second < -1e-9 || third < -1e-9;
  const hasPositive = first > 1e-9 || second > 1e-9 || third > 1e-9;
  return !(hasNegative && hasPositive);
};

const componentPatch = (
  component: readonly Triangle[],
  options: WallPatchAnalysisOptions,
): WallPatch => {
  const seed = component[0];
  if (!seed) throw new Error("Wall component cannot be empty");
  const normal = normalize(component.reduce<Vec3>(
    (sum, triangle) => add(sum, multiply(triangle.normal, triangle.area)),
    [0, 0, 0],
  ));
  const worldUp: Vec3 = [0, 1, 0];
  const verticalAxis = normalize(subtract(worldUp, multiply(normal, dot(worldUp, normal))));
  const horizontalAxis = normalize(cross(verticalAxis, normal));
  const points = component.flatMap((triangle) => triangle.points);
  const horizontalValues = points.map((point) => dot(point, horizontalAxis));
  const verticalValues = points.map((point) => dot(point, verticalAxis));
  const minimumHorizontal = Math.min(...horizontalValues);
  const maximumHorizontal = Math.max(...horizontalValues);
  const minimumVertical = Math.min(...verticalValues);
  const maximumVertical = Math.max(...verticalValues);
  const planeDistance = component.reduce(
    (sum, triangle) => sum + triangle.planeDistance * triangle.area,
    0,
  ) / component.reduce((sum, triangle) => sum + triangle.area, 0);
  const origin = add(
    multiply(horizontalAxis, minimumHorizontal),
    multiply(verticalAxis, minimumVertical),
    multiply(normal, planeDistance),
  );
  const center = add(
    multiply(horizontalAxis, (minimumHorizontal + maximumHorizontal) / 2),
    multiply(verticalAxis, (minimumVertical + maximumVertical) / 2),
    multiply(normal, planeDistance),
  );
  const width = maximumHorizontal - minimumHorizontal;
  const height = maximumVertical - minimumVertical;
  const area = component.reduce((sum, triangle) => sum + triangle.area, 0);
  const cellSize = options.occupancyCellSizeMeters;
  const columns = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(height / cellSize));
  const occupied = new Uint8Array(columns * rows);
  for (const triangle of component) {
    const projected = triangle.points.map((point): Point2 => [
      dot(point, horizontalAxis) - minimumHorizontal,
      dot(point, verticalAxis) - minimumVertical,
    ]) as unknown as readonly [Point2, Point2, Point2];
    const minimumColumn = Math.max(0, Math.floor(
      Math.min(...projected.map((point) => point[0])) / cellSize,
    ));
    const maximumColumn = Math.min(columns - 1, Math.floor(
      Math.max(...projected.map((point) => point[0])) / cellSize,
    ));
    const minimumRow = Math.max(0, Math.floor(
      Math.min(...projected.map((point) => point[1])) / cellSize,
    ));
    const maximumRow = Math.min(rows - 1, Math.floor(
      Math.max(...projected.map((point) => point[1])) / cellSize,
    ));
    for (let row = minimumRow; row <= maximumRow; row += 1) {
      for (let column = minimumColumn; column <= maximumColumn; column += 1) {
        const point: Point2 = [(column + 0.5) * cellSize, (row + 0.5) * cellSize];
        if (pointInTriangle(point, projected)) occupied[row * columns + column] = 1;
      }
    }
  }
  const filledCellRuns: [number, number, number][] = [];
  let filledCellCount = 0;
  for (let row = 0; row < rows; row += 1) {
    let column = 0;
    while (column < columns) {
      while (column < columns && occupied[row * columns + column] === 0) column += 1;
      if (column >= columns) break;
      const start = column;
      while (column < columns && occupied[row * columns + column] === 1) {
        column += 1;
        filledCellCount += 1;
      }
      filledCellRuns.push([row, start, column - start]);
    }
  }
  const stableParts = [
    ...roundedVector(normal),
    rounded(planeDistance),
    ...roundedVector(center),
    rounded(width),
    rounded(height),
  ];
  const id = `wall-${createHash("sha256").update(stableParts.join("|")).digest("hex").slice(0, 12)}`;
  return {
    id,
    nodeName: seed.nodeName,
    primitiveIndex: seed.primitiveIndex,
    materialName: seed.materialName,
    triangleCount: component.length,
    originMeters: roundedVector(origin),
    centerMeters: roundedVector(center),
    normal: roundedVector(normal),
    horizontalAxis: roundedVector(horizontalAxis),
    verticalAxis: roundedVector(verticalAxis),
    widthMeters: rounded(width),
    heightMeters: rounded(height),
    surfaceAreaSquareMeters: rounded(area),
    occupancyRatio: rounded(filledCellCount / (columns * rows)),
    occupancy: {
      cellSizeMeters: cellSize,
      columns,
      rows,
      filledCellRuns,
    },
  };
};

export const analyzeWallPatches = async (
  glbPath: string,
  optionOverrides: Partial<WallPatchAnalysisOptions> = {},
): Promise<WallPatchAnalysis> => {
  const options = resolveOptions(optionOverrides);
  const bytes = await readFile(glbPath);
  const document = await new NodeIO().read(glbPath);
  const nodes = document.getRoot().listScenes().flatMap((scene) => visitNodes(scene.listChildren()));
  const triangles: Triangle[] = [];
  let triangleCount = 0;
  let degenerateTriangleCount = 0;
  for (const node of nodes) {
    const result = nodeTriangles(node, options, triangles.length);
    triangles.push(...result.triangles);
    triangleCount += result.triangleCount;
    degenerateTriangleCount += result.degenerateTriangleCount;
  }

  const edgeTriangles = new Map<string, number[]>();
  for (const [triangleIndex, triangle] of triangles.entries()) {
    for (const [left, right] of [[0, 1], [1, 2], [2, 0]] as const) {
      const key = edgeKey(
        triangle.weldedVertexKeys[left],
        triangle.weldedVertexKeys[right],
      );
      const members = edgeTriangles.get(key) ?? [];
      members.push(triangleIndex);
      edgeTriangles.set(key, members);
    }
  }
  const adjacency = triangles.map(() => new Set<number>());
  const minimumNormalDot = Math.cos(options.coplanarNormalToleranceDegrees * Math.PI / 180);
  for (const members of edgeTriangles.values()) {
    if (members.length !== 2) continue;
    const [leftIndex, rightIndex] = members;
    if (leftIndex === undefined || rightIndex === undefined) continue;
    const left = triangles[leftIndex];
    const right = triangles[rightIndex];
    if (
      !left
      || !right
      || left.surfaceKey !== right.surfaceKey
      || dot(left.normal, right.normal) < minimumNormalDot
    ) continue;
    adjacency[leftIndex]?.add(rightIndex);
    adjacency[rightIndex]?.add(leftIndex);
  }

  const visited = new Set<number>();
  const components: Triangle[][] = [];
  for (const [seedIndex, seed] of triangles.entries()) {
    if (visited.has(seedIndex)) continue;
    const component: Triangle[] = [];
    const queue = [seedIndex];
    visited.add(seedIndex);
    while (queue.length > 0) {
      const currentIndex = queue.shift();
      if (currentIndex === undefined) continue;
      const current = triangles[currentIndex];
      if (!current) continue;
      component.push(current);
      for (const neighborIndex of adjacency[currentIndex] ?? []) {
        if (visited.has(neighborIndex)) continue;
        const neighbor = triangles[neighborIndex];
        if (!neighbor || dot(seed.normal, neighbor.normal) < minimumNormalDot) continue;
        const withinAnchorPlane = neighbor.points.every((point) =>
          Math.abs(dot(seed.normal, point) - seed.planeDistance)
            <= options.coplanarDistanceToleranceMeters);
        if (!withinAnchorPlane) continue;
        visited.add(neighborIndex);
        queue.push(neighborIndex);
      }
    }
    components.push(component);
  }

  const allPatches = components.map((component) => componentPatch(component, options));
  const patches = allPatches
    .filter((patch) =>
      patch.widthMeters >= options.minimumWidthMeters
      && patch.heightMeters >= options.minimumHeightMeters
      && patch.surfaceAreaSquareMeters >= options.minimumAreaSquareMeters)
    .sort((left, right) => left.id.localeCompare(right.id));

  return {
    schemaVersion: 1,
    source: {
      file: basename(glbPath),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    coordinateSystem: "right-handed-y-up",
    linearUnit: "meter",
    options,
    statistics: {
      triangleCount,
      verticalTriangleCount: triangles.length,
      degenerateTriangleCount,
      coplanarComponentCount: components.length,
      rejectedSmallComponentCount: allPatches.length - patches.length,
    },
    patches,
  };
};
