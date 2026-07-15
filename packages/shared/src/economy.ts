import type {
  EconomyEvent,
  InputCommand,
  PlayerState,
  SimulationState,
} from "./types";
import { createWeaponState, weaponInSlot, withWeaponInSlot } from "./loadout";
import { WEAPONS } from "./weapons";

export const stepEconomy = (
  state: SimulationState,
  inputs: readonly InputCommand[],
): Pick<SimulationState, "players"> & { events: readonly EconomyEvent[] } => {
  const players: Record<string, PlayerState> = { ...state.players };
  const events: EconomyEvent[] = [];
  for (const command of inputs) {
    if (command.tick !== state.tick || !command.buy) continue;
    const player = players[command.playerId];
    if (!player) continue;
    const definition = WEAPONS[command.buy.weaponId];
    let reason: EconomyEvent["reason"];
    if (!state.round.enabled || state.round.phase !== "buy") reason = "wrong_phase";
    else if (!definition) reason = "unknown_weapon";
    else if (weaponInSlot(player.loadout, definition.slot)?.weaponId === definition.id) {
      reason = "already_owned";
    }
    else if (player.credits < definition.cost) reason = "insufficient_credits";

    if (!definition || reason) {
      events.push({
        type: "buyResult",
        tick: state.tick,
        playerId: player.id,
        weaponId: command.buy.weaponId,
        accepted: false,
        ...(reason ? { reason } : {}),
        credits: player.credits,
      });
      continue;
    }
    players[player.id] = withWeaponInSlot(
      { ...player, credits: player.credits - definition.cost },
      definition.slot,
      createWeaponState(definition, state.tick),
      true,
    );
    events.push({
      type: "buyResult",
      tick: state.tick,
      playerId: player.id,
      weaponId: definition.id,
      accepted: true,
      credits: player.credits - definition.cost,
    });
  }
  return { players, events };
};
