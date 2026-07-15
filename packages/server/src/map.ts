import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  decodeCollisionHeightfield,
  parseMapAuthoring,
  type MapSpawnPoint,
  type PlayerState,
  type SimulationWorld,
  type Vec3,
} from "@fps/shared";

type MapMetadata = Readonly<{
  mapName: string;
  geometry: {
    bounds: { min: readonly [number, number, number]; max: readonly [number, number, number] };
  };
  spawnPoints: readonly MapSpawnPoint[];
  bombSites?: unknown;
  ropes?: unknown;
  artifacts: { deterministicCollision: string };
}>;

export type RuntimeSpawn = Readonly<{ position: Vec3; yaw: number }>;

export type RuntimeMap = Readonly<{
  name: string;
  world: SimulationWorld;
  spawns: Readonly<Record<PlayerState["team"], readonly RuntimeSpawn[]>>;
  fallbackSpawnTeams: readonly PlayerState["team"][];
}>;

export const loadRuntimeMap = async (
  name = process.env.FPS_MAP ?? "split",
): Promise<RuntimeMap> => {
  const mapsRoot = process.env.FPS_MAPS_ROOT
    ? new URL(`file://${process.env.FPS_MAPS_ROOT.replace(/\/$/, "")}/`)
    : new URL("../../../maps/", import.meta.url);
  const directory = new URL(`${name}/`, mapsRoot);
  const metadata = JSON.parse(
    await readFile(fileURLToPath(new URL("meta.json", directory)), "utf8"),
  ) as MapMetadata;
  const collisionBytes = await readFile(
    fileURLToPath(new URL(metadata.artifacts.deterministicCollision, directory)),
  );
  const heightfield = decodeCollisionHeightfield(collisionBytes);
  const authoring = parseMapAuthoring(metadata);
  const toVec3 = (position: readonly [number, number, number]): Vec3 => ({
    x: position[0],
    y: position[1],
    z: position[2],
  });
  let attackers = metadata.spawnPoints
    .filter((spawn) => spawn.team === "attackers")
    .map((spawn) => ({ position: toVec3(spawn.position), yaw: spawn.yaw }));
  let defenders = metadata.spawnPoints
    .filter((spawn) => spawn.team === "defenders")
    .map((spawn) => ({ position: toVec3(spawn.position), yaw: spawn.yaw }));
  const fallbackSpawnTeams: PlayerState["team"][] = [];
  const centerFallback: RuntimeSpawn = {
    position: {
      x: (metadata.geometry.bounds.min[0] + metadata.geometry.bounds.max[0]) / 2,
      y: metadata.geometry.bounds.min[1],
      z: (metadata.geometry.bounds.min[2] + metadata.geometry.bounds.max[2]) / 2,
    },
    yaw: 0,
  };
  if (attackers.length === 0) {
    fallbackSpawnTeams.push("attackers");
    const source = defenders[0] ?? centerFallback;
    attackers = [{ position: source.position, yaw: source.yaw + Math.PI }];
  }
  if (defenders.length === 0) {
    fallbackSpawnTeams.push("defenders");
    const source = attackers[0] ?? centerFallback;
    defenders = [{ position: source.position, yaw: source.yaw + Math.PI }];
  }
  return {
    name: metadata.mapName,
    world: {
      floorHeight: Math.min(...metadata.geometry.bounds.min.slice(1, 2)),
      bounds: {
        min: toVec3(metadata.geometry.bounds.min),
        max: toVec3(metadata.geometry.bounds.max),
      },
      obstacles: [],
      heightfield,
      bombSites: authoring.bombSites,
      ropes: authoring.ropes,
    },
    spawns: { attackers, defenders },
    fallbackSpawnTeams,
  };
};
