import type { PlayerState, RoundEvent, SimulationState } from "./types";
import { createDefaultLoadout } from "./loadout";

export const eliminationRoundWinner = (
  state: SimulationState,
  attackers: readonly PlayerState[],
  defenders: readonly PlayerState[],
): PlayerState["team"] | undefined => {
  if (attackers.every((player) => !player.alive)) return "defenders";
  if (defenders.every((player) => !player.alive)) return "attackers";
  if (state.tick >= state.round.phaseEndsAtTick) return "defenders";
  return undefined;
};

export const spikeRoundWinner = (
  state: SimulationState,
  attackers: readonly PlayerState[],
  defenders: readonly PlayerState[],
): PlayerState["team"] | undefined => {
  if (state.round.spike.status === "defused") return "defenders";
  if (state.round.spike.status === "detonated") return "attackers";
  if (defenders.every((player) => !player.alive)) return "attackers";
  if (state.round.spike.status === "planted" || state.round.spike.status === "defusing") {
    return undefined;
  }
  if (attackers.every((player) => !player.alive)) return "defenders";
  if (state.tick >= state.round.phaseEndsAtTick) return "defenders";
  return undefined;
};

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

const clampCredits = (state: SimulationState, credits: number): number =>
  Math.min(state.economyConfig.maximumCredits, credits);

const preparePlayers = (
  state: SimulationState,
  resetLoadouts: boolean,
): Record<string, PlayerState> => {
  const spikeCarrierId = Object.values(state.players)
    .filter((player) => player.team === "attackers")
    .map((player) => player.id)
    .sort()[0];
  return Object.fromEntries(
    Object.entries(state.players).map(([id, player]) => {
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
          hasSpike: id === spikeCarrierId,
          objectiveEquipped: false,
          loadout:
            resetLoadouts || !player.alive
              ? createDefaultLoadout(state.tick)
              : player.loadout,
        },
      ];
    }),
  );
};

export const stepRound = (
  state: SimulationState,
): Pick<SimulationState, "players" | "round"> & { events: readonly RoundEvent[] } => {
  if (!state.round.enabled) return { players: state.players, round: state.round, events: [] };
  const attackers = Object.values(state.players).filter((player) => player.team === "attackers");
  const defenders = Object.values(state.players).filter((player) => player.team === "defenders");

  if (state.round.phase === "warmup") {
    if (attackers.length === 0 || defenders.length === 0) {
      return { players: state.players, round: state.round, events: [] };
    }
    const round = {
      ...state.round,
      phase: "buy" as const,
      phaseEndsAtTick: state.tick + state.roundConfig.buyPhaseTicks,
      roundNumber: 1,
      spike: freshSpike(state),
    };
    return {
      players: preparePlayers(state, true),
      round,
      events: [{ type: "roundTransition", tick: state.tick, phase: "buy", roundNumber: 1 }],
    };
  }

  if (state.round.phase === "buy" && state.tick >= state.round.phaseEndsAtTick) {
    const round = {
      ...state.round,
      phase: "live" as const,
      phaseEndsAtTick: state.tick + state.roundConfig.livePhaseTicks,
    };
    return {
      players: state.players,
      round,
      events: [{ type: "roundTransition", tick: state.tick, phase: "live", roundNumber: round.roundNumber }],
    };
  }

  if (state.round.phase === "live") {
    // Objective resolution is intentionally isolated here so plant/defuse can
    // add its own resolver without changing economy, scoring, or phase timing.
    const winner = state.roundConfig.objective === "spike"
      ? spikeRoundWinner(state, attackers, defenders)
      : eliminationRoundWinner(state, attackers, defenders);
    if (!winner) return { players: state.players, round: state.round, events: [] };

    const loser = winner === "attackers" ? "defenders" : "attackers";
    const loserStreak = loser === "attackers"
      ? state.round.attackerLossStreak
      : state.round.defenderLossStreak;
    const lossReward = state.economyConfig.lossRewards[Math.min(2, loserStreak)]!;
    const players = Object.fromEntries(
      Object.entries(state.players).map(([id, player]) => [
        id,
        {
          ...player,
          credits: clampCredits(
            state,
            player.credits +
              (player.team === winner ? state.economyConfig.roundWinReward : lossReward),
          ),
        },
      ]),
    );
    const attackerScore = state.round.attackerScore + (winner === "attackers" ? 1 : 0);
    const defenderScore = state.round.defenderScore + (winner === "defenders" ? 1 : 0);
    const round = {
      ...state.round,
      phase: "roundEnd" as const,
      phaseEndsAtTick: state.tick + state.roundConfig.roundEndTicks,
      attackerScore,
      defenderScore,
      attackerLossStreak: winner === "attackers" ? 0 : Math.min(2, loserStreak + 1),
      defenderLossStreak: winner === "defenders" ? 0 : Math.min(2, loserStreak + 1),
      roundWinner: winner,
    };
    return {
      players,
      round,
      events: [
        { type: "roundTransition", tick: state.tick, phase: "roundEnd", roundNumber: round.roundNumber, winner },
      ],
    };
  }

  if (state.round.phase === "roundEnd" && state.tick >= state.round.phaseEndsAtTick) {
    const winner: PlayerState["team"] | undefined = state.round.attackerScore >= state.roundConfig.roundsToWin
      ? "attackers"
      : state.round.defenderScore >= state.roundConfig.roundsToWin
        ? "defenders"
        : undefined;
    if (winner) {
      const round = { ...state.round, phase: "matchEnd" as const, matchWinner: winner };
      return {
        players: state.players,
        round,
        events: [
          { type: "roundTransition", tick: state.tick, phase: "matchEnd", roundNumber: round.roundNumber, winner },
        ],
      };
    }
    const { roundWinner: _roundWinner, matchWinner: _matchWinner, ...roundBase } = state.round;
    const round = {
      ...roundBase,
      phase: "buy" as const,
      phaseEndsAtTick: state.tick + state.roundConfig.buyPhaseTicks,
      roundNumber: state.round.roundNumber + 1,
      spike: freshSpike(state),
    };
    return {
      players: preparePlayers(state, false),
      round,
      events: [
        { type: "roundTransition", tick: state.tick, phase: "buy", roundNumber: round.roundNumber },
      ],
    };
  }
  return { players: state.players, round: state.round, events: [] };
};
