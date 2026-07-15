import {
  DEFAULT_MOVEMENT_CONFIG,
  decodeCollisionHeightfield,
  parseMapAuthoring,
  type CollisionHeightfield,
  type MapAuthoring,
} from "@fps/shared";
import { NavMeshQuery, importNavMesh, init, type NavMesh } from "recast-navigation";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  analyzeWallPatches,
  type WallPatch,
  type WallPatchAnalysis,
  type WallPatchAnalysisOptions,
} from "./wall-patch-analysis";

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];

export type DecorationPlacementPolicy = Readonly<{
  maximumStepHeightMeters: number;
  quietSpawnRadiusMeters: number;
  ropeExclusionPaddingMeters: number;
  siteReviewRingMeters: readonly [number, number];
}>;

export type DecorationPlacementOptions = Readonly<{
  wall?: Partial<WallPatchAnalysisOptions>;
  policy?: Partial<DecorationPlacementPolicy>;
  zones?: readonly DecorationZone[];
  exclusions?: readonly DecorationExclusion[];
  authoringContents?: string;
}>;

export type DecorationExclusion = Readonly<{
  id: string;
  centerMeters: Vec3;
  radiusMeters: number;
}>;

export type DecorationZone = Readonly<{
  id: string;
  kind: "spawn" | "site" | "rope" | "route";
  centerMeters: Vec3;
  sourceIds: readonly string[];
  assignPatches: boolean;
  eligiblePatchZoneIds: readonly string[];
}>;

export type PlacementWallPatch = WallPatch & Readonly<{
  gameplaySide: 1 | -1;
  gameplayFacingNormal: Vec3;
  localFloorMeters: number;
  visibleHeightAboveFloorMeters: number;
  reachableSampleCount: number;
  zoneId: string;
  quietSpawnZone: boolean;
  ropeExclusionIds: readonly string[];
  siteReviewIds: readonly string[];
  zoneRouteDistanceMeters: number;
  zoneAssignmentMethod: "nav-path" | "euclidean-fallback";
  routeDistancesMeters: Readonly<Record<string, number>>;
}>;

export type DecorationNavigationRoute = Readonly<{
  id: string;
  fromZoneId: string;
  toZoneId: string;
  distanceMeters: number;
  points: readonly Vec3[];
}>;

export type DecorationPlacementAnalysis = Readonly<{
  schemaVersion: 1;
  mapName: string;
  coordinateSystem: "right-handed-y-up";
  linearUnit: "meter";
  authoringSource: Readonly<{ file: "authoring.json"; sha256: string }>;
  collisionHeightfieldSource: Readonly<{ file: "collision.bin"; sha256: string }>;
  policy: DecorationPlacementPolicy;
  wallAnalysis: Omit<WallPatchAnalysis, "patches">;
  zones: readonly DecorationZone[];
  exclusions: readonly DecorationExclusion[];
  navigation: Readonly<{
    source: Readonly<{ file: "nav.bin"; sha256: string }> | null;
    routes: readonly DecorationNavigationRoute[];
  }>;
  statistics: Readonly<{
    wallPatchCount: number;
    gameplayFacingPatchCount: number;
    exteriorOrUnreachablePatchCount: number;
    reachableHeightfieldCellCount: number;
  }>;
  patches: readonly PlacementWallPatch[];
}>;

const rounded = (value: number): number => {
  const result = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(result, -0) ? 0 : result;
};

const positive = (value: number, name: string): number => {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be positive`);
  return value;
};

const resolvePolicy = (
  overrides: Partial<DecorationPlacementPolicy> = {},
): DecorationPlacementPolicy => {
  const siteReviewRingMeters = overrides.siteReviewRingMeters ?? [4, 12];
  if (
    siteReviewRingMeters.length !== 2
    || siteReviewRingMeters[0] <= 0
    || siteReviewRingMeters[1] <= siteReviewRingMeters[0]
  ) throw new Error("siteReviewRingMeters must be an increasing positive pair");
  return {
    maximumStepHeightMeters: positive(
      overrides.maximumStepHeightMeters ?? DEFAULT_MOVEMENT_CONFIG.maximumStepHeightMeters,
      "maximumStepHeightMeters",
    ),
    quietSpawnRadiusMeters: positive(
      overrides.quietSpawnRadiusMeters ?? 10,
      "quietSpawnRadiusMeters",
    ),
    ropeExclusionPaddingMeters: positive(
      overrides.ropeExclusionPaddingMeters ?? 0.75,
      "ropeExclusionPaddingMeters",
    ),
    siteReviewRingMeters,
  };
};

const distance = (left: Vec2, right: Vec2): number =>
  Math.hypot(left[0] - right[0], left[1] - right[1]);

const centroid = (points: readonly Vec2[]): Vec2 => {
  if (points.length === 0) throw new Error("Cannot find the centroid of an empty point set");
  const total = points.reduce<Vec2>(
    (sum, point) => [sum[0] + point[0], sum[1] + point[1]],
    [0, 0],
  );
  return [rounded(total[0] / points.length), rounded(total[1] / points.length)];
};

const centroid3 = (points: readonly Vec3[]): Vec3 => {
  if (points.length === 0) throw new Error("Cannot find the centroid of an empty point set");
  const total = points.reduce<Vec3>(
    (sum, point) => [sum[0] + point[0], sum[1] + point[1], sum[2] + point[2]],
    [0, 0, 0],
  );
  return [
    rounded(total[0] / points.length),
    rounded(total[1] / points.length),
    rounded(total[2] / points.length),
  ];
};

const placementZones = (
  authoring: MapAuthoring,
  additionalZones: readonly DecorationZone[] = [],
): DecorationZone[] => {
  const zones: DecorationZone[] = [];
  for (const team of ["attackers", "defenders"] as const) {
    const spawns = authoring.spawnPoints.filter((spawn) => spawn.team === team);
    if (spawns.length === 0) continue;
    zones.push({
      id: team === "attackers" ? "attacker-spawn" : "defender-spawn",
      kind: "spawn",
      centerMeters: centroid3(spawns.map((spawn) => spawn.position)),
      sourceIds: spawns.map((spawn) => spawn.id),
      assignPatches: true,
      eligiblePatchZoneIds: [],
    });
  }
  for (const site of authoring.bombSites) {
    zones.push({
      id: `site-${site.label.toLowerCase()}`,
      kind: "site",
      centerMeters: [centroid(site.vertices)[0], site.minimumY, centroid(site.vertices)[1]],
      sourceIds: [site.id],
      assignPatches: true,
      eligiblePatchZoneIds: [],
    });
  }
  const claimedSourceIds = new Set(additionalZones.flatMap((zone) => zone.sourceIds));
  for (const rope of authoring.ropes) {
    if (claimedSourceIds.has(rope.id)) continue;
    zones.push({
      id: rope.id,
      kind: "rope",
      centerMeters: [rope.x, rope.minimumY, rope.z],
      sourceIds: [rope.id],
      assignPatches: true,
      eligiblePatchZoneIds: [],
    });
  }
  const ids = new Set(zones.map((zone) => zone.id));
  for (const zone of additionalZones) {
    if (ids.has(zone.id)) throw new Error(`Decoration zone ids must be unique: ${zone.id}`);
    ids.add(zone.id);
    zones.push(zone);
  }
  return zones;
};

const cellAt = (
  heightfield: CollisionHeightfield,
  x: number,
  z: number,
): number | undefined => {
  const column = Math.floor((x - heightfield.originX) / heightfield.cellSize);
  const row = Math.floor((z - heightfield.originZ) / heightfield.cellSize);
  if (column < 0 || row < 0 || column >= heightfield.columns || row >= heightfield.rows) {
    return undefined;
  }
  return row * heightfield.columns + column;
};

const nearestFiniteCell = (
  heightfield: CollisionHeightfield,
  x: number,
  z: number,
): number | undefined => {
  const initial = cellAt(heightfield, x, z);
  if (initial === undefined) return undefined;
  const initialColumn = initial % heightfield.columns;
  const initialRow = Math.floor(initial / heightfield.columns);
  for (let radius = 0; radius <= 5; radius += 1) {
    for (let rowOffset = -radius; rowOffset <= radius; rowOffset += 1) {
      for (let columnOffset = -radius; columnOffset <= radius; columnOffset += 1) {
        if (Math.max(Math.abs(rowOffset), Math.abs(columnOffset)) !== radius) continue;
        const column = initialColumn + columnOffset;
        const row = initialRow + rowOffset;
        if (column < 0 || row < 0 || column >= heightfield.columns || row >= heightfield.rows) {
          continue;
        }
        const index = row * heightfield.columns + column;
        if (Number.isFinite(heightfield.heights[index])) return index;
      }
    }
  }
  return undefined;
};

const reachableCells = (
  heightfield: CollisionHeightfield,
  authoring: MapAuthoring,
  maximumStepHeightMeters: number,
): Uint8Array => {
  const reachable = new Uint8Array(heightfield.heights.length);
  const queue: number[] = [];
  for (const spawn of authoring.spawnPoints) {
    const start = nearestFiniteCell(heightfield, spawn.position[0], spawn.position[2]);
    if (start === undefined || reachable[start] === 1) continue;
    reachable[start] = 1;
    queue.push(start);
  }
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0], [1, 0],
    [-1, 1], [0, 1], [1, 1],
  ] as const;
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) continue;
    const currentHeight = heightfield.heights[current];
    if (currentHeight === undefined || !Number.isFinite(currentHeight)) continue;
    const column = current % heightfield.columns;
    const row = Math.floor(current / heightfield.columns);
    for (const [columnOffset, rowOffset] of neighbors) {
      const nextColumn = column + columnOffset;
      const nextRow = row + rowOffset;
      if (
        nextColumn < 0
        || nextRow < 0
        || nextColumn >= heightfield.columns
        || nextRow >= heightfield.rows
      ) continue;
      const next = nextRow * heightfield.columns + nextColumn;
      if (reachable[next] === 1) continue;
      const nextHeight = heightfield.heights[next];
      if (
        nextHeight === undefined
        || !Number.isFinite(nextHeight)
        || Math.abs(nextHeight - currentHeight) > maximumStepHeightMeters
      ) continue;
      reachable[next] = 1;
      queue.push(next);
    }
  }
  return reachable;
};

const sideSamples = (
  patch: WallPatch,
  side: 1 | -1,
  heightfield: CollisionHeightfield,
  reachable: Uint8Array,
): number[] => {
  const floorHeights: number[] = [];
  for (const horizontalFraction of [-0.35, 0, 0.35]) {
    for (const normalOffset of [0.3, 0.5, 0.75, 1]) {
      const x = patch.centerMeters[0]
        + patch.horizontalAxis[0] * patch.widthMeters * horizontalFraction
        + patch.normal[0] * normalOffset * side;
      const z = patch.centerMeters[2]
        + patch.horizontalAxis[2] * patch.widthMeters * horizontalFraction
        + patch.normal[2] * normalOffset * side;
      const index = cellAt(heightfield, x, z);
      if (index === undefined || reachable[index] !== 1) continue;
      const height = heightfield.heights[index];
      if (height !== undefined && Number.isFinite(height)) floorHeights.push(height);
    }
  }
  return floorHeights;
};

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
  return rounded(value);
};

const pointToSegmentDistance = (point: Vec2, start: Vec2, end: Vec2): number => {
  const dx = end[0] - start[0];
  const dz = end[1] - start[1];
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared <= 1e-12) return distance(point, start);
  const amount = Math.max(0, Math.min(1,
    ((point[0] - start[0]) * dx + (point[1] - start[1]) * dz) / lengthSquared));
  return distance(point, [start[0] + dx * amount, start[1] + dz * amount]);
};

const distanceToPolygon = (point: Vec2, vertices: readonly Vec2[]): number => {
  let minimum = Number.POSITIVE_INFINITY;
  for (let index = 0; index < vertices.length; index += 1) {
    const start = vertices[index];
    const end = vertices[(index + 1) % vertices.length];
    if (start && end) minimum = Math.min(minimum, pointToSegmentDistance(point, start, end));
  }
  return minimum;
};

type NavigationContext = Readonly<{
  navMesh: NavMesh;
  query: NavMeshQuery;
  sha256: string;
}>;

const loadNavigation = async (mapDirectory: string): Promise<NavigationContext | undefined> => {
  const bytes = await readFile(join(mapDirectory, "nav.bin")).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  });
  if (!bytes) return undefined;
  await init();
  const source = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { navMesh } = importNavMesh(source);
  return {
    navMesh,
    query: new NavMeshQuery(navMesh),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
};

const pathDistance = (points: readonly Vec3[]): number => {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) continue;
    total += Math.hypot(
      current[0] - previous[0],
      current[1] - previous[1],
      current[2] - previous[2],
    );
  }
  return rounded(total);
};

const navigationPath = (
  query: NavMeshQuery | undefined,
  start: Vec3,
  end: Vec3,
): readonly Vec3[] | undefined => {
  if (!query) return undefined;
  const result = query.computePath(
    { x: start[0], y: start[1], z: start[2] },
    { x: end[0], y: end[1], z: end[2] },
    { halfExtents: { x: 2, y: 6, z: 2 }, maxPathPolys: 2048, maxStraightPathPoints: 256 },
  );
  if (!result.success || result.path.length === 0) return undefined;
  return result.path.map((point): Vec3 => [rounded(point.x), rounded(point.y), rounded(point.z)]);
};

const navigationRoutes = (
  zones: readonly DecorationZone[],
  query: NavMeshQuery | undefined,
): DecorationNavigationRoute[] => {
  if (!query) return [];
  const origins = zones.filter((zone) => zone.kind === "spawn");
  const destinations = zones.filter((zone) => zone.kind === "site" || zone.kind === "route");
  const routes: DecorationNavigationRoute[] = [];
  for (const origin of origins) {
    for (const destination of destinations) {
      const points = navigationPath(query, origin.centerMeters, destination.centerMeters);
      if (!points) continue;
      routes.push({
        id: `${origin.id}-to-${destination.id}`,
        fromZoneId: origin.id,
        toZoneId: destination.id,
        distanceMeters: pathDistance(points),
        points,
      });
    }
  }
  return routes;
};

const classifyPatch = (
  patch: WallPatch,
  heightfield: CollisionHeightfield,
  reachable: Uint8Array,
  authoring: MapAuthoring,
  zones: readonly DecorationZone[],
  exclusions: readonly DecorationExclusion[],
  policy: DecorationPlacementPolicy,
  query: NavMeshQuery | undefined,
): PlacementWallPatch | undefined => {
  const positiveSamples = sideSamples(patch, 1, heightfield, reachable);
  const negativeSamples = sideSamples(patch, -1, heightfield, reachable);
  if (positiveSamples.length === 0 && negativeSamples.length === 0) return undefined;
  const gameplaySide: 1 | -1 = positiveSamples.length >= negativeSamples.length ? 1 : -1;
  const samples = gameplaySide === 1 ? positiveSamples : negativeSamples;
  const localFloorMeters = median(samples);
  const topY = patch.originMeters[1] + patch.verticalAxis[1] * patch.heightMeters;
  const visibleHeightAboveFloorMeters = rounded(topY - localFloorMeters);
  if (visibleHeightAboveFloorMeters < 0.8) return undefined;
  const center: Vec2 = [patch.centerMeters[0], patch.centerMeters[2]];
  const gameplayFacingNormal: Vec3 = [
    rounded(patch.normal[0] * gameplaySide),
    rounded(patch.normal[1] * gameplaySide),
    rounded(patch.normal[2] * gameplaySide),
  ];
  const navigationStart: Vec3 = [
    patch.centerMeters[0] + gameplayFacingNormal[0] * 0.5,
    localFloorMeters,
    patch.centerMeters[2] + gameplayFacingNormal[2] * 0.5,
  ];
  const zoneDistances = zones.map((candidate) => {
    const path = navigationPath(query, navigationStart, candidate.centerMeters);
    const fallback = Math.hypot(
      navigationStart[0] - candidate.centerMeters[0],
      navigationStart[1] - candidate.centerMeters[1],
      navigationStart[2] - candidate.centerMeters[2],
    );
    return {
      zone: candidate,
      distanceMeters: path ? pathDistance(path) : rounded(fallback),
      method: path ? "nav-path" as const : "euclidean-fallback" as const,
    };
  });
  const assignment = zoneDistances.filter((entry) => entry.zone.assignPatches).sort((left, right) =>
    left.distanceMeters - right.distanceMeters || left.zone.id.localeCompare(right.zone.id))[0];
  if (!assignment) return undefined;
  const halfWidth = patch.widthMeters / 2;
  const start: Vec2 = [
    patch.centerMeters[0] - patch.horizontalAxis[0] * halfWidth,
    patch.centerMeters[2] - patch.horizontalAxis[2] * halfWidth,
  ];
  const end: Vec2 = [
    patch.centerMeters[0] + patch.horizontalAxis[0] * halfWidth,
    patch.centerMeters[2] + patch.horizontalAxis[2] * halfWidth,
  ];
  const quietSpawnZone = zones.some((candidate) =>
    candidate.kind === "spawn"
      && pointToSegmentDistance(
        [candidate.centerMeters[0], candidate.centerMeters[2]],
        start,
        end,
      ) <= policy.quietSpawnRadiusMeters);
  const ropeExclusionIds = exclusions
    .filter((exclusion) => pointToSegmentDistance(
      [exclusion.centerMeters[0], exclusion.centerMeters[2]],
      start,
      end,
    ) <= exclusion.radiusMeters + policy.ropeExclusionPaddingMeters)
    .map((exclusion) => exclusion.id);
  const siteReviewIds = authoring.bombSites
    .filter((site) => {
      const wallDistance = Math.min(
        distanceToPolygon(start, site.vertices),
        distanceToPolygon(center, site.vertices),
        distanceToPolygon(end, site.vertices),
      );
      return wallDistance >= policy.siteReviewRingMeters[0]
        && wallDistance <= policy.siteReviewRingMeters[1];
    })
    .map((site) => site.id);
  return {
    ...patch,
    gameplaySide,
    gameplayFacingNormal,
    localFloorMeters,
    visibleHeightAboveFloorMeters,
    reachableSampleCount: samples.length,
    zoneId: assignment.zone.id,
    quietSpawnZone,
    ropeExclusionIds,
    siteReviewIds,
    zoneRouteDistanceMeters: assignment.distanceMeters,
    zoneAssignmentMethod: assignment.method,
    routeDistancesMeters: Object.fromEntries(zoneDistances.map((entry) => [
      entry.zone.id,
      entry.distanceMeters,
    ])),
  };
};

export const analyzeDecorationPlacement = async (
  mapDirectory: string,
  options: DecorationPlacementOptions = {},
): Promise<DecorationPlacementAnalysis> => {
  const policy = resolvePolicy(options.policy);
  const authoringContents = options.authoringContents
    ?? await readFile(join(mapDirectory, "authoring.json"), "utf8");
  const authoring = parseMapAuthoring(JSON.parse(authoringContents));
  const collisionHeightfieldBytes = await readFile(join(mapDirectory, "collision.bin"));
  const heightfield = decodeCollisionHeightfield(collisionHeightfieldBytes);
  const wallAnalysis = await analyzeWallPatches(join(mapDirectory, "collision.glb"), options.wall);
  const reachable = reachableCells(heightfield, authoring, policy.maximumStepHeightMeters);
  const zones = placementZones(authoring, options.zones);
  const exclusions = [...new Map([
    ...authoring.ropes.map((rope): readonly [string, DecorationExclusion] => [rope.id, {
      id: rope.id,
      centerMeters: [rope.x, rope.minimumY, rope.z],
      radiusMeters: rope.radius,
    }]),
    ...(options.exclusions ?? []).map(
      (exclusion): readonly [string, DecorationExclusion] => [exclusion.id, exclusion],
    ),
  ]).values()];
  if (zones.length === 0) {
    throw new Error("Decoration placement analysis needs at least one authored spawn, site, or rope");
  }
  const navigation = await loadNavigation(mapDirectory);
  const routes = navigationRoutes(zones, navigation?.query);
  const patches = wallAnalysis.patches.flatMap((patch) => {
    const classified = classifyPatch(
      patch,
      heightfield,
      reachable,
      authoring,
      zones,
      exclusions,
      policy,
      navigation?.query,
    );
    return classified ? [classified] : [];
  });
  navigation?.query.destroy();
  navigation?.navMesh.destroy();
  const { patches: _geometricPatches, ...wallAnalysisSummary } = wallAnalysis;
  return {
    schemaVersion: 1,
    mapName: authoring.mapName,
    coordinateSystem: "right-handed-y-up",
    linearUnit: "meter",
    authoringSource: {
      file: "authoring.json",
      sha256: createHash("sha256").update(authoringContents).digest("hex"),
    },
    collisionHeightfieldSource: {
      file: "collision.bin",
      sha256: createHash("sha256").update(collisionHeightfieldBytes).digest("hex"),
    },
    policy,
    wallAnalysis: wallAnalysisSummary,
    zones,
    exclusions,
    navigation: {
      source: navigation ? { file: "nav.bin", sha256: navigation.sha256 } : null,
      routes,
    },
    statistics: {
      wallPatchCount: wallAnalysis.patches.length,
      gameplayFacingPatchCount: patches.length,
      exteriorOrUnreachablePatchCount: wallAnalysis.patches.length - patches.length,
      reachableHeightfieldCellCount: reachable.reduce((sum, cell) => sum + cell, 0),
    },
    patches,
  };
};
