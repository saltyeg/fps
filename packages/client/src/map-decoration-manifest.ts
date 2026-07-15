export type DecorationVector3 = readonly [number, number, number];

export type MapDecorationPlacement = Readonly<{
  id: string;
  assetId: string;
  file: string;
  kind: string;
  blendMode: "alpha" | "multiply" | "opaque";
  colorSpace: "srgb" | "linear";
  worldCenterMeters: DecorationVector3;
  sizeMeters: readonly [number, number];
  gameplayFacingNormal: DecorationVector3;
  horizontalAxis: DecorationVector3;
  verticalAxis: DecorationVector3;
  opacity: number;
}>;

export type MapDecorationManifest = Readonly<{
  schemaVersion: 1;
  mapName: string;
  placements: readonly MapDecorationPlacement[];
}>;

export type DecorationPlaneBasis = Readonly<{
  horizontalAxis: DecorationVector3;
  verticalAxis: DecorationVector3;
  frontNormal: DecorationVector3;
}>;

const AXIS_EPSILON = 1e-8;
const ORTHONORMAL_TOLERANCE = 1e-3;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nonEmptyString = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value;
};

const finiteNumber = (value: unknown, field: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${field} must be a finite number`);
  }
  return value;
};

const finiteVector3 = (value: unknown, field: string): DecorationVector3 => {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error(`${field} must contain three finite numbers`);
  }
  return [
    finiteNumber(value[0], `${field}[0]`),
    finiteNumber(value[1], `${field}[1]`),
    finiteNumber(value[2], `${field}[2]`),
  ];
};

const positivePair = (value: unknown, field: string): readonly [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error(`${field} must contain two positive numbers`);
  }
  const width = finiteNumber(value[0], `${field}[0]`);
  const height = finiteNumber(value[1], `${field}[1]`);
  if (width <= 0 || height <= 0) throw new Error(`${field} must contain two positive numbers`);
  return [width, height];
};

const dot = (left: DecorationVector3, right: DecorationVector3): number =>
  left[0] * right[0] + left[1] * right[1] + left[2] * right[2];

const cross = (left: DecorationVector3, right: DecorationVector3): DecorationVector3 => [
  left[1] * right[2] - left[2] * right[1],
  left[2] * right[0] - left[0] * right[2],
  left[0] * right[1] - left[1] * right[0],
];

const scale = (value: DecorationVector3, factor: number): DecorationVector3 => [
  value[0] * factor,
  value[1] * factor,
  value[2] * factor,
];

const normalize = (value: DecorationVector3, field: string): DecorationVector3 => {
  const length = Math.hypot(...value);
  if (length <= AXIS_EPSILON) throw new Error(`${field} must be non-zero`);
  return scale(value, 1 / length);
};

/**
 * Produces a proper right-handed basis for a Babylon plane whose visible front is local +Z.
 * Small export-rounding errors are corrected, while mirrored or materially skewed axes fail.
 */
export const decorationPlaneBasis = (
  horizontalAxis: DecorationVector3,
  verticalAxis: DecorationVector3,
  gameplayFacingNormal: DecorationVector3,
): DecorationPlaneBasis => {
  const horizontal = normalize(horizontalAxis, "horizontalAxis");
  const vertical = normalize(verticalAxis, "verticalAxis");
  const requestedNormal = normalize(gameplayFacingNormal, "gameplayFacingNormal");

  if (
    Math.abs(dot(horizontal, vertical)) > ORTHONORMAL_TOLERANCE
    || Math.abs(dot(horizontal, requestedNormal)) > ORTHONORMAL_TOLERANCE
    || Math.abs(dot(vertical, requestedNormal)) > ORTHONORMAL_TOLERANCE
  ) throw new Error("decoration axes must be mutually perpendicular");

  const derivedNormal = normalize(cross(horizontal, vertical), "derived normal");
  if (dot(derivedNormal, requestedNormal) < 1 - ORTHONORMAL_TOLERANCE) {
    throw new Error("horizontalAxis × verticalAxis must face gameplayFacingNormal");
  }

  // Rebuild vertical/normal from the requested facing direction so Babylon receives an exact
  // rotation basis even when the serialized vectors were rounded independently.
  const correctedVertical = normalize(cross(requestedNormal, horizontal), "verticalAxis");
  const correctedNormal = normalize(cross(horizontal, correctedVertical), "front normal");
  return {
    horizontalAxis: horizontal,
    verticalAxis: correctedVertical,
    frontNormal: correctedNormal,
  };
};

export const transformDecorationPlaneVector = (
  basis: DecorationPlaneBasis,
  localVector: DecorationVector3,
): DecorationVector3 => [
  basis.horizontalAxis[0] * localVector[0]
    + basis.verticalAxis[0] * localVector[1]
    + basis.frontNormal[0] * localVector[2],
  basis.horizontalAxis[1] * localVector[0]
    + basis.verticalAxis[1] * localVector[1]
    + basis.frontNormal[1] * localVector[2],
  basis.horizontalAxis[2] * localVector[0]
    + basis.verticalAxis[2] * localVector[1]
    + basis.frontNormal[2] * localVector[2],
];

const relativeAssetPath = (value: unknown, field: string): string => {
  const path = nonEmptyString(value, field);
  const segments = path.split("/");
  if (
    path.startsWith("/")
    || path.includes("\\")
    || path.includes("?")
    || path.includes("#")
    || segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")
  ) throw new Error(`${field} must be a safe map-relative path`);
  return path;
};

const placement = (value: unknown, index: number): MapDecorationPlacement => {
  const field = `placements[${index}]`;
  if (!isRecord(value)) throw new Error(`${field} must be an object`);
  if (
    value.blendMode !== "alpha"
    && value.blendMode !== "multiply"
    && value.blendMode !== "opaque"
  ) {
    throw new Error(`${field}.blendMode must be alpha, multiply, or opaque`);
  }
  if (value.colorSpace !== "srgb" && value.colorSpace !== "linear") {
    throw new Error(`${field}.colorSpace must be srgb or linear`);
  }
  const opacity = finiteNumber(value.opacity, `${field}.opacity`);
  if (opacity < 0 || opacity > 1) throw new Error(`${field}.opacity must be between 0 and 1`);
  const horizontalAxis = finiteVector3(value.horizontalAxis, `${field}.horizontalAxis`);
  const verticalAxis = finiteVector3(value.verticalAxis, `${field}.verticalAxis`);
  const gameplayFacingNormal = finiteVector3(
    value.gameplayFacingNormal,
    `${field}.gameplayFacingNormal`,
  );
  try {
    decorationPlaneBasis(horizontalAxis, verticalAxis, gameplayFacingNormal);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${field} has invalid orientation: ${reason}`);
  }
  return {
    id: nonEmptyString(value.id, `${field}.id`),
    assetId: nonEmptyString(value.assetId, `${field}.assetId`),
    file: relativeAssetPath(value.file, `${field}.file`),
    kind: nonEmptyString(value.kind, `${field}.kind`),
    blendMode: value.blendMode,
    colorSpace: value.colorSpace,
    worldCenterMeters: finiteVector3(value.worldCenterMeters, `${field}.worldCenterMeters`),
    sizeMeters: positivePair(value.sizeMeters, `${field}.sizeMeters`),
    gameplayFacingNormal,
    horizontalAxis,
    verticalAxis,
    opacity,
  };
};

export const parseMapDecorationManifest = (value: unknown): MapDecorationManifest => {
  if (!isRecord(value)) throw new Error("Map decoration manifest must be an object");
  if (value.schemaVersion !== 1) throw new Error("Map decoration manifest schemaVersion must be 1");
  const mapName = nonEmptyString(value.mapName, "mapName");
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(mapName)) {
    throw new Error("mapName must be a lowercase map identifier");
  }
  if (!Array.isArray(value.placements)) throw new Error("placements must be an array");
  const placements = value.placements.map(placement);
  const ids = new Set<string>();
  for (const item of placements) {
    if (ids.has(item.id)) throw new Error(`placement id ${item.id} is duplicated`);
    ids.add(item.id);
  }
  return { schemaVersion: 1, mapName, placements };
};

export const mapDecorationTextureUrl = (mapName: string, file: string): string =>
  `/${encodeURIComponent(mapName)}/${file.split("/").map(encodeURIComponent).join("/")}`;
