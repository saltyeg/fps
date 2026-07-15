import {
  DEFAULT_COMBAT_CONFIG,
  DEFAULT_ECONOMY_CONFIG,
  DEFAULT_MOVEMENT_CONFIG,
  DEFAULT_ROUND_CONFIG,
  DEFAULT_SIMULATION_SEED,
} from "./config";
import { vec3 } from "./math";
import { createDefaultLoadout } from "./loadout";
import type { PlayerState, SimulationState, SimulationWorld } from "./types";

export const createBoxArenaWorld = (): SimulationWorld => ({
  floorHeight: 0,
  bounds: {
    min: vec3(-12, 0, -12),
    max: vec3(12, 5, 12),
  },
  obstacles: [
    { min: vec3(-1.5, 0, 2), max: vec3(1.5, 2, 2.8) },
    { min: vec3(4, 0, -2), max: vec3(5, 1, 2) }
  ],
  bombSites: [{
    id: "site-a",
    label: "A",
    vertices: [[-2, -2], [2, -2], [2, 2], [-2, 2]],
    minimumY: -0.5,
    maximumY: 2.5,
  }],
  ropes: [],
});

export const createPlayerState = (
  id: string,
  team: PlayerState["team"] = "attackers",
  position = vec3(0, 0, -5),
  displayName = id,
): PlayerState => ({
  id,
  displayName,
  team,
  position,
  spawnPosition: position,
  velocity: vec3(),
  yaw: 0,
  pitch: 0,
  grounded: true,
  crouchAlpha: 0,
  capsuleHeight: DEFAULT_MOVEMENT_CONFIG.standingCapsuleHeightMeters,
  noclip: false,
  tagTicksRemaining: 0,
  maximumHealth: DEFAULT_COMBAT_CONFIG.maximumHealth,
  health: DEFAULT_COMBAT_CONFIG.maximumHealth,
  alive: true,
  respawnTicksRemaining: 0,
  credits: DEFAULT_ECONOMY_CONFIG.startingCredits,
  kills: 0,
  deaths: 0,
  hasSpike: false,
  objectiveEquipped: false,
  loadout: createDefaultLoadout(0, "vandal"),
});

export const createSimulationState = (
  playerIds: readonly string[] = ["local"],
): SimulationState => ({
  tick: 0,
  randomSeed: DEFAULT_SIMULATION_SEED,
  movementConfig: DEFAULT_MOVEMENT_CONFIG,
  combatConfig: DEFAULT_COMBAT_CONFIG,
  economyConfig: DEFAULT_ECONOMY_CONFIG,
  roundConfig: DEFAULT_ROUND_CONFIG,
  round: {
    enabled: false,
    phase: "warmup",
    phaseEndsAtTick: 0,
    roundNumber: 0,
    attackerScore: 0,
    defenderScore: 0,
    attackerLossStreak: 0,
    defenderLossStreak: 0,
    spike: { status: "carried", progressTicks: 0, defuseCheckpointTicks: 0 },
  },
  world: createBoxArenaWorld(),
  players: Object.fromEntries(
    playerIds.map((id, index) => [
      id,
      createPlayerState(
        id,
        index === 0 ? "attackers" : "defenders",
        index === 0 ? vec3(0, 0, -5) : vec3((index - 1) * 4 - 4, 0, 7),
      ),
    ]),
  ),
  events: [],
});
