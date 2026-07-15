import {
  stepSimulation,
  weaponInSlot,
  type InputCommand,
  type PlayerLoadout,
  type PlayerState,
  type SimulationState,
} from "@fps/shared";

const predictedLoadout = (
  authoritative: PlayerState,
  predicted: PlayerState,
): PlayerLoadout => {
  const requestedSlot = predicted.loadout.activeSlot;
  const authoritativeWeapon = weaponInSlot(authoritative.loadout, requestedSlot);
  const predictedWeapon = weaponInSlot(predicted.loadout, requestedSlot);
  if (
    !authoritativeWeapon ||
    !predictedWeapon ||
    authoritativeWeapon.weaponId !== predictedWeapon.weaponId
  ) {
    return authoritative.loadout;
  }
  return {
    ...authoritative.loadout,
    activeSlot: requestedSlot,
    [requestedSlot]: {
      ...authoritativeWeapon,
      magazineAmmo: predictedWeapon.magazineAmmo,
      nextFireTick: predictedWeapon.nextFireTick,
      lastFireTick: predictedWeapon.lastFireTick,
      sprayIndex: predictedWeapon.sprayIndex,
      triggerHeld: predictedWeapon.triggerHeld,
    },
  };
};

export const predictClientStep = (
  state: SimulationState,
  localPlayerId: string,
  command?: InputCommand,
): SimulationState => {
  const predicted = stepSimulation(state, command ? [command] : []);
  const authoritativeLocal = state.players[localPlayerId];
  const predictedLocal = predicted.players[localPlayerId];
  if (!authoritativeLocal || !predictedLocal) {
    return { ...predicted, round: state.round, players: state.players, events: [] };
  }
  const local: PlayerState = {
    ...authoritativeLocal,
    position: predictedLocal.position,
    velocity: predictedLocal.velocity,
    yaw: predictedLocal.yaw,
    pitch: predictedLocal.pitch,
    grounded: predictedLocal.grounded,
    crouchAlpha: predictedLocal.crouchAlpha,
    capsuleHeight: predictedLocal.capsuleHeight,
    noclip: predictedLocal.noclip,
    tagTicksRemaining: predictedLocal.tagTicksRemaining,
    loadout: predictedLoadout(authoritativeLocal, predictedLocal),
  };
  return {
    ...predicted,
    round: state.round,
    players: { ...state.players, [localPlayerId]: local },
    events: predicted.events.filter(
      (event) => event.type === "shot" && event.shooterId === localPlayerId,
    ),
  };
};

export const reconcilePrediction = (
  authoritative: SimulationState,
  localPlayerId: string,
  pendingInputs: readonly InputCommand[],
  leadTicks = 2,
): SimulationState => {
  const commands = [...pendingInputs]
    .filter((command) => command.playerId === localPlayerId && command.tick >= authoritative.tick)
    .sort((left, right) => left.tick - right.tick);
  const maximumCommandTick = commands.at(-1)?.tick ?? authoritative.tick - 1;
  const targetTick = Math.max(authoritative.tick + leadTicks, maximumCommandTick + 1);
  let predicted = authoritative;
  while (predicted.tick < targetTick) {
    const command = commands.find((candidate) => candidate.tick === predicted.tick);
    predicted = predictClientStep(predicted, localPlayerId, command);
  }
  return predicted;
};
