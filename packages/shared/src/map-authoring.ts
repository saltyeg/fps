import type { Vec3 } from "./math";
import type { BombSiteDefinition, PlayerState, RopeDefinition } from "./types";

export type MapSpawnPoint = Readonly<{
  id: string;
  team: PlayerState["team"];
  position: readonly [number, number, number];
  yaw: number;
}>;

export type MapBombSite = BombSiteDefinition;
export type MapRope = RopeDefinition;

export type MapAuthoring = Readonly<{
  schemaVersion: 2;
  mapName: string;
  spawnPoints: readonly MapSpawnPoint[];
  bombSites: readonly MapBombSite[];
  ropes: readonly MapRope[];
}>;

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Expected an object");
  }
  return value as Record<string, unknown>;
};

const string = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value.trim();
};

const finite = (value: unknown, field: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${field} must be a finite number`);
  }
  return value;
};

const tuple2 = (value: unknown, field: string): readonly [number, number] => {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error(`${field} must contain exactly two numbers`);
  }
  return [finite(value[0], `${field}[0]`), finite(value[1], `${field}[1]`)];
};

const tuple3 = (value: unknown, field: string): readonly [number, number, number] => {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error(`${field} must contain exactly three numbers`);
  }
  return [
    finite(value[0], `${field}[0]`),
    finite(value[1], `${field}[1]`),
    finite(value[2], `${field}[2]`),
  ];
};

const team = (value: unknown, field: string): PlayerState["team"] => {
  if (value !== "attackers" && value !== "defenders") {
    throw new Error(`${field} must be attackers or defenders`);
  }
  return value;
};

const spawnPoint = (value: unknown, index: number): MapSpawnPoint => {
  const item = record(value);
  return {
    id: string(item.id, `spawnPoints[${index}].id`),
    team: team(item.team, `spawnPoints[${index}].team`),
    position: tuple3(item.position, `spawnPoints[${index}].position`),
    yaw: finite(item.yaw, `spawnPoints[${index}].yaw`),
  };
};

const polygonArea = (vertices: readonly (readonly [number, number])[]): number => {
  let doubledArea = 0;
  for (let index = 0; index < vertices.length; index += 1) {
    const current = vertices[index]!;
    const next = vertices[(index + 1) % vertices.length]!;
    doubledArea += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(doubledArea) / 2;
};

const bombSite = (value: unknown, index: number): MapBombSite => {
  const field = `bombSites[${index}]`;
  const item = record(value);
  if (!Array.isArray(item.vertices) || item.vertices.length < 3) {
    throw new Error(`${field}.vertices must contain at least three corners`);
  }
  const vertices = item.vertices.map((vertex, vertexIndex) =>
    tuple2(vertex, `${field}.vertices[${vertexIndex}]`),
  );
  if (polygonArea(vertices) < 0.01) {
    throw new Error(`${field}.vertices must enclose a non-zero area`);
  }
  const minimumY = finite(item.minimumY, `${field}.minimumY`);
  const maximumY = finite(item.maximumY, `${field}.maximumY`);
  if (maximumY <= minimumY) {
    throw new Error(`${field}.maximumY must be greater than minimumY`);
  }
  return {
    id: string(item.id, `${field}.id`),
    label: string(item.label, `${field}.label`),
    vertices,
    minimumY,
    maximumY,
  };
};

const rope = (value: unknown, index: number): MapRope => {
  const field = `ropes[${index}]`;
  const item = record(value);
  const minimumY = finite(item.minimumY, `${field}.minimumY`);
  const maximumY = finite(item.maximumY, `${field}.maximumY`);
  const radius = finite(item.radius, `${field}.radius`);
  if (maximumY <= minimumY) throw new Error(`${field}.maximumY must be greater than minimumY`);
  if (radius <= 0) throw new Error(`${field}.radius must be positive`);
  return {
    id: string(item.id, `${field}.id`),
    x: finite(item.x, `${field}.x`),
    z: finite(item.z, `${field}.z`),
    minimumY,
    maximumY,
    radius,
  };
};

type LegacyVolume = Readonly<{
  id: string;
  label: string;
  center: readonly [number, number, number];
  size: readonly [number, number, number];
  yaw: number;
}>;

const legacyVolume = (value: unknown, field: string): LegacyVolume => {
  const item = record(value);
  const size = tuple3(item.size, `${field}.size`);
  if (size.some((component) => component <= 0)) {
    throw new Error(`${field}.size components must be positive`);
  }
  return {
    id: string(item.id, `${field}.id`),
    label: string(item.label, `${field}.label`),
    center: tuple3(item.center, `${field}.center`),
    size,
    yaw: finite(item.yaw, `${field}.yaw`),
  };
};

const migrateLegacySite = (value: unknown, index: number): MapBombSite => {
  const legacy = legacyVolume(value, `bombSites[${index}]`);
  const cosine = Math.cos(legacy.yaw);
  const sine = Math.sin(legacy.yaw);
  const halfWidth = legacy.size[0] / 2;
  const halfDepth = legacy.size[2] / 2;
  const vertices = ([
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth],
  ] as const).map(([x, z]) => [
    legacy.center[0] + x * cosine + z * sine,
    legacy.center[2] - x * sine + z * cosine,
  ] as const);
  return {
    id: legacy.id,
    label: legacy.label,
    vertices,
    minimumY: legacy.center[1] - legacy.size[1] / 2,
    maximumY: legacy.center[1] + legacy.size[1] / 2,
  };
};

const uniqueIds = (items: readonly { id: string }[], field: string): void => {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error(`${field} contains duplicate id ${item.id}`);
    ids.add(item.id);
  }
};

export const createEmptyMapAuthoring = (mapName: string): MapAuthoring => ({
  schemaVersion: 2,
  mapName,
  spawnPoints: [],
  bombSites: [],
  ropes: [],
});

export const parseMapAuthoring = (value: unknown): MapAuthoring => {
  const input = record(value);
  if (input.schemaVersion !== 1 && input.schemaVersion !== 2) {
    throw new Error("Unsupported map authoring schema version");
  }
  if (!Array.isArray(input.spawnPoints)) throw new Error("spawnPoints must be an array");
  if (!Array.isArray(input.bombSites)) throw new Error("bombSites must be an array");
  if (input.ropes !== undefined && !Array.isArray(input.ropes)) {
    throw new Error("ropes must be an array");
  }
  const spawnPoints = input.spawnPoints.map(spawnPoint);
  const bombSites = input.schemaVersion === 1
    ? input.bombSites.map(migrateLegacySite)
    : input.bombSites.map(bombSite);
  const ropes = (input.ropes ?? []).map(rope);
  uniqueIds(spawnPoints, "spawnPoints");
  uniqueIds(bombSites, "bombSites");
  uniqueIds(ropes, "ropes");
  return {
    schemaVersion: 2,
    mapName: string(input.mapName, "mapName"),
    spawnPoints,
    bombSites,
    ropes,
  };
};

export const tupleToVec3 = (tuple: readonly [number, number, number]): Vec3 => ({
  x: tuple[0],
  y: tuple[1],
  z: tuple[2],
});
