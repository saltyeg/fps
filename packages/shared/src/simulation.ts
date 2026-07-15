import { stepCombat } from "./combat";
import { stepEconomy } from "./economy";
import { stepEquipment } from "./loadout";
import { stepPlayerMovement } from "./movement";
import { stepObjective } from "./objective";
import { stepRound } from "./rounds";
import type { InputCommand, PlayerState, SimulationState } from "./types";

export const stepSimulation = (
  state: SimulationState,
  inputs: readonly InputCommand[],
): SimulationState => {
  const movedPlayers: Record<string, PlayerState> = {};
  for (const [playerId, player] of Object.entries(state.players)) {
    movedPlayers[playerId] = stepPlayerMovement(
      player,
      inputs.find((input) => input.playerId === playerId && input.tick === state.tick),
      state,
    );
  }
  const movedState = { ...state, players: movedPlayers, events: [] };
  const equippedState = {
    ...movedState,
    players: stepEquipment(movedState, inputs),
  };
  const economy = stepEconomy(equippedState, inputs);
  const economyState = { ...equippedState, players: economy.players };
  const combat = stepCombat(economyState, inputs);
  const combatState = { ...economyState, players: combat.players };
  const objective = stepObjective(combatState, inputs);
  const objectiveState = {
    ...combatState,
    players: objective.players,
    round: objective.round,
  };
  const rounds = stepRound(objectiveState);
  return {
    ...combatState,
    players: rounds.players,
    round: rounds.round,
    events: [...economy.events, ...combat.events, ...objective.events, ...rounds.events],
    tick: state.tick + 1,
  };
};
