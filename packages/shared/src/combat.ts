import {
  DEFAULT_COMBAT_CONFIG,
  DEFAULT_MOVEMENT_CONFIG,
  DEFAULT_SIMULATION_SEED,
  SIMULATION_HZ,
} from "./config";
import { heightfieldHeightAt } from "./heightfield";
import { horizontalLength, type Vec3 } from "./math";
import { activeWeapon, withActiveWeapon } from "./loadout";
import type {
  AxisAlignedBox,
  CollisionHeightfield,
  CombatEvent,
  HitRegion,
  InputCommand,
  PlayerState,
  SimulationState,
  WeaponDefinition,
} from "./types";
import { damageAtDistance, weaponDefinition } from "./weapons";

const DEGREES_TO_RADIANS = Math.PI / 180;

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const pseudoRandom = (seed: number): number => {
  let value = seed | 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  return (value >>> 0) / 0x1_0000_0000;
};

export const computeShotDirection = (
  player: PlayerState,
  weapon: WeaponDefinition,
  tick: number,
  randomSeed = DEFAULT_SIMULATION_SEED,
  maximumRunSpeed = DEFAULT_MOVEMENT_CONFIG.runSpeedMetersPerSecond,
  movementAccuracyDeadzoneRatio = DEFAULT_COMBAT_CONFIG.movementAccuracyDeadzoneRatio,
  ropeWalkingSpreadRatio = DEFAULT_COMBAT_CONFIG.ropeWalkingSpreadRatio,
): Vec3 => {
  const weaponState = activeWeapon(player);
  const pattern = weapon.sprayPattern[
    Math.min(weaponState.sprayIndex, weapon.sprayPattern.length - 1)
  ] ?? { yawDegrees: 0, pitchDegrees: 0 };
  const rawSpeedRatio = Math.min(1, horizontalLength(player.velocity) / maximumRunSpeed);
  const speedRatio = Math.max(
    0,
    (rawSpeedRatio - movementAccuracyDeadzoneRatio) /
      (1 - movementAccuracyDeadzoneRatio),
  );
  const movementSpread = weapon.moveInaccuracyDegrees * speedRatio;
  // Noclip is an explicit testing mode. Treat it as a stable firing platform so
  // map/combat QA can place deterministic shots without inheriting jump spread.
  const airSpread = player.grounded || player.noclip ? 0 : weapon.airInaccuracyDegrees;
  const baseSpread =
    weapon.firstShotSpreadDegrees *
    (player.crouchAlpha > 0.5 ? weapon.crouchSpreadMultiplier : 1);
  const ropeSpread = player.ropeId
    ? weapon.moveInaccuracyDegrees * ropeWalkingSpreadRatio
    : 0;
  const spread = Math.max(baseSpread + movementSpread + airSpread, ropeSpread);
  const seed =
    randomSeed ^ hashString(player.id) ^ tick ^ Math.imul(weaponState.sprayIndex + 1, 0x9e3779b1);
  const angle = pseudoRandom(seed) * Math.PI * 2;
  const radius = Math.sqrt(pseudoRandom(seed ^ 0x85ebca6b)) * spread;
  const yaw = player.yaw + (pattern.yawDegrees + Math.cos(angle) * radius) * DEGREES_TO_RADIANS;
  const pitch =
    player.pitch - (pattern.pitchDegrees + Math.sin(angle) * radius) * DEGREES_TO_RADIANS;
  const pitchCosine = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * pitchCosine,
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * pitchCosine,
  };
};

const rayBoxDistance = (origin: Vec3, direction: Vec3, box: AxisAlignedBox): number | undefined => {
  let near = 0;
  let far = DEFAULT_COMBAT_CONFIG.maximumHitscanDistanceMeters;
  for (const axis of ["x", "y", "z"] as const) {
    const component = direction[axis];
    if (Math.abs(component) < 1e-8) {
      if (origin[axis] < box.min[axis] || origin[axis] > box.max[axis]) return undefined;
      continue;
    }
    const inverse = 1 / component;
    let first = (box.min[axis] - origin[axis]) * inverse;
    let second = (box.max[axis] - origin[axis]) * inverse;
    if (first > second) [first, second] = [second, first];
    near = Math.max(near, first);
    far = Math.min(far, second);
    if (near > far) return undefined;
  }
  return near;
};

const raySphereDistance = (
  origin: Vec3,
  direction: Vec3,
  center: Vec3,
  radius: number,
): number | undefined => {
  const offset = {
    x: origin.x - center.x,
    y: origin.y - center.y,
    z: origin.z - center.z,
  };
  const b = offset.x * direction.x + offset.y * direction.y + offset.z * direction.z;
  const c = offset.x ** 2 + offset.y ** 2 + offset.z ** 2 - radius ** 2;
  const discriminant = b ** 2 - c;
  if (discriminant < 0) return undefined;
  const distance = -b - Math.sqrt(discriminant);
  return distance >= 0 ? distance : undefined;
};

type PlayerHit = Readonly<{
  targetId: string;
  region: HitRegion;
  distance: number;
}>;

const nearestPlayerHit = (
  state: SimulationState,
  shooter: PlayerState,
  origin: Vec3,
  direction: Vec3,
  maximumDistance: number,
): PlayerHit | undefined => {
  let nearest: PlayerHit | undefined;
  for (const target of Object.values(state.players)) {
    if (!target.alive || target.id === shooter.id || target.team === shooter.team) continue;
    const height = target.capsuleHeight;
    const halfWidth = state.combatConfig.bodyHalfWidthMeters;
    const regions: readonly [HitRegion, number | undefined][] = [
      [
        "head",
        raySphereDistance(
          origin,
          direction,
          {
            x: target.position.x,
            y: target.position.y + height - state.combatConfig.headCenterOffsetMeters,
            z: target.position.z,
          },
          state.combatConfig.headRadiusMeters,
        ),
      ],
      [
        "body",
        rayBoxDistance(origin, direction, {
          min: {
            x: target.position.x - halfWidth,
            y: target.position.y + height * state.combatConfig.bodyMinimumHeightRatio,
            z: target.position.z - halfWidth,
          },
          max: {
            x: target.position.x + halfWidth,
            y: target.position.y + height * state.combatConfig.bodyMaximumHeightRatio,
            z: target.position.z + halfWidth,
          },
        }),
      ],
      [
        "legs",
        rayBoxDistance(origin, direction, {
          min: {
            x: target.position.x - state.combatConfig.legsHalfWidthMeters,
            y: target.position.y,
            z: target.position.z - state.combatConfig.legsHalfWidthMeters,
          },
          max: {
            x: target.position.x + state.combatConfig.legsHalfWidthMeters,
            y: target.position.y + height * state.combatConfig.legsMaximumHeightRatio,
            z: target.position.z + state.combatConfig.legsHalfWidthMeters,
          },
        }),
      ],
    ];
    for (const [region, distance] of regions) {
      if (
        distance !== undefined &&
        distance <= maximumDistance &&
        (!nearest || distance < nearest.distance)
      ) {
        nearest = { targetId: target.id, region, distance };
      }
    }
  }
  return nearest;
};

const pointAlongRay = (origin: Vec3, direction: Vec3, distance: number): Vec3 => ({
  x: origin.x + direction.x * distance,
  y: origin.y + direction.y * distance,
  z: origin.z + direction.z * distance,
});

export const rayHeightfieldDistance = (
  heightfield: CollisionHeightfield,
  origin: Vec3,
  direction: Vec3,
  maximumDistance = DEFAULT_COMBAT_CONFIG.maximumHitscanDistanceMeters,
): number | undefined => {
  const step = heightfield.cellSize * 0.5;
  let previousDistance = 0;
  for (let distance = step; distance <= maximumDistance; distance += step) {
    const point = pointAlongRay(origin, direction, distance);
    const surface = heightfieldHeightAt(heightfield, point.x, point.z);
    if (surface === undefined || point.y > surface + 0.001) {
      previousDistance = distance;
      continue;
    }
    let near = Math.max(0, previousDistance);
    let far = distance;
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const middle = (near + far) / 2;
      const middlePoint = pointAlongRay(origin, direction, middle);
      const middleSurface = heightfieldHeightAt(
        heightfield,
        middlePoint.x,
        middlePoint.z,
      );
      if (middleSurface !== undefined && middlePoint.y <= middleSurface + 0.001) far = middle;
      else near = middle;
    }
    return far;
  }
  return undefined;
};

const respawnPlayers = (state: SimulationState): Record<string, PlayerState> =>
  state.round.enabled && state.round.phase !== "warmup"
    ? { ...state.players }
    :
  Object.fromEntries(
    Object.entries(state.players).map(([id, player]) => {
      if (player.alive) return [id, player];
      if (player.respawnTicksRemaining > 1) {
        return [id, { ...player, respawnTicksRemaining: player.respawnTicksRemaining - 1 }];
      }
      const { ropeId: _ropeId, ...detachedPlayer } = player;
      return [
        id,
        {
          ...detachedPlayer,
          position: player.spawnPosition,
          velocity: { x: 0, y: 0, z: 0 },
          health: player.maximumHealth,
          alive: true,
          respawnTicksRemaining: 0,
          tagTicksRemaining: 0,
        },
      ];
    }),
  );

export const stepCombat = (
  state: SimulationState,
  inputs: readonly InputCommand[],
): Pick<SimulationState, "players" | "events"> => {
  const players = respawnPlayers(state);
  const events: CombatEvent[] = [];
  for (const shooterId of Object.keys(players).sort()) {
    let shooter = players[shooterId]!;
    if (!shooter.alive) continue;
    if (shooter.objectiveEquipped) continue;
    if (
      state.round.enabled &&
      state.round.phase !== "live" &&
      state.round.phase !== "warmup"
    ) {
      continue;
    }
    const command = inputs.find((input) => input.playerId === shooterId && input.tick === state.tick);
    let weaponState = activeWeapon(shooter);
    const definition = weaponDefinition(weaponState.weaponId);
    if (!command?.buttons.fire) {
      const resetTicks = state.combatConfig.sprayResetTicks;
      if (
        weaponState.triggerHeld ||
        (state.tick - weaponState.lastFireTick >= resetTicks && weaponState.sprayIndex !== 0)
      ) {
        shooter = withActiveWeapon(
          shooter,
          {
            ...weaponState,
            triggerHeld: false,
            ...(state.tick - weaponState.lastFireTick >= resetTicks ? { sprayIndex: 0 } : {}),
          },
        );
        players[shooterId] = shooter;
      }
      continue;
    }
    const wasTriggerHeld = weaponState.triggerHeld;
    weaponState = { ...weaponState, triggerHeld: true };
    shooter = withActiveWeapon(shooter, weaponState);
    players[shooterId] = shooter;
    if (!definition.automatic && wasTriggerHeld) continue;
    if (
      state.tick < weaponState.nextFireTick ||
      (definition.slot !== "knife" && weaponState.magazineAmmo <= 0)
    ) continue;

    const eyeHeight =
      state.movementConfig.standingEyeHeightMeters +
      (state.movementConfig.crouchedEyeHeightMeters -
        state.movementConfig.standingEyeHeightMeters) *
        shooter.crouchAlpha;
    const origin = {
      x: shooter.position.x,
      y: shooter.position.y + eyeHeight,
      z: shooter.position.z,
    };
    const direction = computeShotDirection(
      shooter,
      definition,
      state.tick,
      state.randomSeed,
      state.movementConfig.runSpeedMetersPerSecond,
      state.combatConfig.movementAccuracyDeadzoneRatio,
      state.combatConfig.ropeWalkingSpreadRatio,
    );
    const maximumDistance = definition.slot === "knife"
      ? definition.damage.at(-1)!.maximumDistanceMeters
      : state.combatConfig.maximumHitscanDistanceMeters;
    let worldDistance = state.world.obstacles.reduce((nearest, obstacle) => {
      const distance = rayBoxDistance(origin, direction, obstacle);
      return distance === undefined ? nearest : Math.min(nearest, distance);
    }, maximumDistance);
    if (state.world.heightfield) {
      const distance = rayHeightfieldDistance(
        state.world.heightfield,
        origin,
        direction,
        worldDistance,
      );
      if (distance !== undefined) worldDistance = Math.min(worldDistance, distance);
    }
    const hit = nearestPlayerHit(state, shooter, origin, direction, worldDistance);
    const endDistance = hit?.distance ?? worldDistance;
    const end = pointAlongRay(origin, direction, endDistance);
    events.push({
      type: "shot",
      tick: state.tick,
      shooterId,
      weaponId: definition.id,
      shotIndex: weaponState.sprayIndex,
      origin,
      end,
    });
    players[shooterId] = withActiveWeapon(
      shooter,
      {
        ...weaponState,
        magazineAmmo:
          definition.slot === "knife"
            ? weaponState.magazineAmmo
            : weaponState.magazineAmmo - 1,
        nextFireTick:
          Math.max(state.tick, weaponState.nextFireTick) +
          SIMULATION_HZ / definition.fireRateRoundsPerSecond,
        lastFireTick: state.tick,
        sprayIndex: weaponState.sprayIndex + 1,
      },
    );

    if (!hit) continue;
    const target = players[hit.targetId];
    if (!target?.alive) continue;
    const band = damageAtDistance(definition, hit.distance);
    const damage = band[hit.region];
    const health = Math.max(0, target.health - damage);
    const killed = health === 0;
    players[hit.targetId] = {
      ...target,
      health,
      alive: !killed,
      deaths: target.deaths + (killed ? 1 : 0),
      respawnTicksRemaining: killed ? state.combatConfig.respawnTicks : 0,
      tagTicksRemaining: state.movementConfig.tagDurationTicks,
    };
    events.push({
      type: "hit",
      tick: state.tick,
      shooterId,
      targetId: hit.targetId,
      region: hit.region,
      damage,
      remainingHealth: health,
      point: end,
    });
    if (killed) {
      const creditedShooter = players[shooterId]!;
      players[shooterId] = {
        ...creditedShooter,
        kills: creditedShooter.kills + 1,
        credits: Math.min(
          state.economyConfig.maximumCredits,
          creditedShooter.credits + state.economyConfig.killReward,
        ),
      };
      events.push({
        type: "kill",
        tick: state.tick,
        killerId: shooterId,
        victimId: hit.targetId,
        region: hit.region,
      });
    }
  }
  return { players, events };
};
