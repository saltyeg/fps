import { createDefaultLoadout } from "./loadout";
import type { PlayerState, SimulationState } from "./types";
import { weaponDefinition } from "./weapons";

export type DebugPlayerAction =
  | Readonly<{ type: "credits"; amount: number }>
  | Readonly<{ type: "heal" }>
  | Readonly<{ type: "kill" }>
  | Readonly<{ type: "respawn" }>
  | Readonly<{ type: "ammo" }>;

export type DebugRoundAction = "start" | "next" | "reset";

const freshSpike = (state: SimulationState) => {
  const carrierId = Object.values(state.players)
    .filter((player) => player.team === "attackers")
    .map((player) => player.id)
    .sort()[0];
  return {
    status: "carried" as const,
    ...(carrierId ? { carrierId } : {}),
    progressTicks: 0,
    defuseCheckpointTicks: 0,
  };
};

const respawnPlayer = (player: PlayerState): PlayerState => {
  const { ropeId: _ropeId, ...detachedPlayer } = player;
  return {
    ...detachedPlayer,
    position: player.spawnPosition,
    velocity: { x: 0, y: 0, z: 0 },
    health: player.maximumHealth,
    alive: true,
    respawnTicksRemaining: 0,
    tagTicksRemaining: 0,
  };
};

const updatePlayer = (
  state: SimulationState,
  player: PlayerState,
  action: DebugPlayerAction,
): PlayerState => {
  if (action.type === "credits") {
    return {
      ...player,
      credits: Math.min(state.economyConfig.maximumCredits, Math.max(0, Math.floor(action.amount))),
    };
  }
  if (action.type === "heal") {
    return {
      ...player,
      health: player.maximumHealth,
      alive: true,
      respawnTicksRemaining: 0,
      tagTicksRemaining: 0,
    };
  }
  if (action.type === "kill") {
    return {
      ...player,
      velocity: { x: 0, y: 0, z: 0 },
      health: 0,
      alive: false,
      respawnTicksRemaining: state.combatConfig.respawnTicks,
    };
  }
  if (action.type === "respawn") return respawnPlayer(player);
  const refill = (weapon: PlayerState["loadout"]["secondary"]) => {
    const definition = weaponDefinition(weapon.weaponId);
    return {
      ...weapon,
      magazineAmmo: definition.magazineSize,
      reserveAmmo: definition.reserveAmmo,
      triggerHeld: false,
      sprayIndex: 0,
      nextFireTick: state.tick,
    };
  };
  return {
    ...player,
    loadout: {
      ...player.loadout,
      ...(player.loadout.primary ? { primary: refill(player.loadout.primary) } : {}),
      secondary: refill(player.loadout.secondary),
      knife: refill(player.loadout.knife),
    },
  };
};

export const applyDebugPlayerAction = (
  state: SimulationState,
  target: string,
  action: DebugPlayerAction,
): Readonly<{ state: SimulationState; changed: number }> => {
  let changed = 0;
  const players = Object.fromEntries(
    Object.entries(state.players).map(([id, player]) => {
      if (target !== "all" && target !== id) return [id, player];
      changed += 1;
      return [id, updatePlayer(state, player, action)];
    }),
  );
  return {
    state: changed === 0 ? state : { ...state, players },
    changed,
  };
};

export const applyDebugRoundAction = (
  state: SimulationState,
  action: DebugRoundAction,
): SimulationState => {
  if (action === "next") {
    return {
      ...state,
      round: { ...state.round, enabled: true, phaseEndsAtTick: state.tick },
    };
  }
  const players = Object.fromEntries(
    Object.entries(state.players).map(([id, player]) => {
      const respawned = respawnPlayer(player);
      const carrierId = freshSpike(state).carrierId;
      return [id, {
        ...respawned,
        hasSpike: id === carrierId,
        objectiveEquipped: false,
      }];
    }),
  );
  if (action === "start") {
    return {
      ...state,
      players,
      round: {
        ...state.round,
        enabled: true,
        phase: "live",
        phaseEndsAtTick: state.tick + state.roundConfig.livePhaseTicks,
        roundNumber: Math.max(1, state.round.roundNumber),
        spike: freshSpike(state),
      },
    };
  }
  return {
    ...state,
    players: Object.fromEntries(
      Object.entries(players).map(([id, player]) => [
        id,
        { ...player, loadout: createDefaultLoadout(state.tick) },
      ]),
    ),
    round: {
      enabled: true,
      phase: "buy",
      phaseEndsAtTick: state.tick + state.roundConfig.buyPhaseTicks,
      roundNumber: 1,
      attackerScore: 0,
      defenderScore: 0,
      attackerLossStreak: 0,
      defenderLossStreak: 0,
      spike: freshSpike(state),
    },
  };
};
