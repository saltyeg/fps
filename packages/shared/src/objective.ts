import { horizontalLength } from "./math";
import type {
  BombSiteDefinition,
  InputCommand,
  ObjectiveEvent,
  PlayerState,
  SimulationState,
  SpikeState,
} from "./types";

const pointInsidePolygon = (
  x: number,
  z: number,
  vertices: readonly (readonly [number, number])[],
): boolean => {
  let inside = false;
  for (let current = 0, previous = vertices.length - 1; current < vertices.length; previous = current++) {
    const [currentX, currentZ] = vertices[current]!;
    const [previousX, previousZ] = vertices[previous]!;
    if (
      (currentZ > z) !== (previousZ > z) &&
      x < ((previousX - currentX) * (z - currentZ)) / (previousZ - currentZ) + currentX
    ) {
      inside = !inside;
    }
  }
  return inside;
};

export const bombSiteAtPlayer = (
  state: SimulationState,
  player: PlayerState,
): BombSiteDefinition | undefined =>
  state.world.bombSites.find(
    (site) =>
      player.position.y >= site.minimumY &&
      player.position.y <= site.maximumY &&
      pointInsidePolygon(player.position.x, player.position.z, site.vertices),
  );

export const removePlayerFromSimulation = (
  state: SimulationState,
  playerId: string,
): SimulationState => {
  const departingPlayer = state.players[playerId];
  if (!departingPlayer) return state;
  const players = { ...state.players };
  delete players[playerId];
  const carryingSpike =
    (state.round.spike.status === "carried" || state.round.spike.status === "planting") &&
    state.round.spike.carrierId === playerId;
  return {
    ...state,
    players,
    ...(carryingSpike
      ? {
          round: {
            ...state.round,
            spike: {
              status: "dropped" as const,
              position: departingPlayer.position,
              progressTicks: 0,
              defuseCheckpointTicks: 0,
            },
          },
        }
      : {}),
  };
};

const commandFor = (
  state: SimulationState,
  inputs: readonly InputCommand[],
  playerId: string,
): InputCommand | undefined =>
  inputs.find((input) => input.tick === state.tick && input.playerId === playerId);

const canInteract = (state: SimulationState, player: PlayerState): boolean =>
  player.alive &&
  player.grounded &&
  player.ropeId === undefined &&
  horizontalLength(player.velocity) <=
    state.roundConfig.objectiveInteractionMaximumSpeedMetersPerSecond;

export const stepObjective = (
  state: SimulationState,
  inputs: readonly InputCommand[],
): Pick<SimulationState, "players" | "round"> & { events: readonly ObjectiveEvent[] } => {
  if (!state.round.enabled || state.round.phase !== "live") {
    return { players: state.players, round: state.round, events: [] };
  }
  const players: Record<string, PlayerState> = { ...state.players };
  const events: ObjectiveEvent[] = [];
  let spike: SpikeState = state.round.spike;
  const carrier = spike.carrierId ? players[spike.carrierId] : undefined;

  if ((spike.status === "carried" || spike.status === "planting") && carrier && !carrier.alive) {
    players[carrier.id] = { ...carrier, hasSpike: false, objectiveEquipped: false };
    spike = {
      status: "dropped",
      position: carrier.position,
      progressTicks: 0,
      defuseCheckpointTicks: 0,
    };
    events.push({ type: "spikeDropped", tick: state.tick, playerId: carrier.id, position: carrier.position });
  }

  if (spike.status === "dropped" && spike.position) {
    const position = spike.position;
    const picker = Object.values(players)
      .filter((player) => player.team === "attackers" && player.alive)
      .sort((left, right) => left.id.localeCompare(right.id))
      .find(
        (player) =>
          Math.hypot(
            player.position.x - position.x,
            player.position.y - position.y,
            player.position.z - position.z,
          ) <= state.roundConfig.spikePickupRadiusMeters,
      );
    if (picker) {
      players[picker.id] = { ...picker, hasSpike: true, objectiveEquipped: false };
      spike = {
        status: "carried",
        carrierId: picker.id,
        progressTicks: 0,
        defuseCheckpointTicks: 0,
      };
      events.push({ type: "spikePickedUp", tick: state.tick, playerId: picker.id });
    }
  }

  if (spike.status === "carried" || spike.status === "planting") {
    const activeCarrier = spike.carrierId ? players[spike.carrierId] : undefined;
    if (activeCarrier?.hasSpike) {
      const command = commandFor(state, inputs, activeCarrier.id);
      const site = bombSiteAtPlayer(state, activeCarrier);
      const planting =
        activeCarrier.objectiveEquipped &&
        command?.buttons.use === true &&
        canInteract(state, activeCarrier) &&
        site !== undefined;
      if (planting && site) {
        const progressTicks = spike.progressTicks + 1;
        if (progressTicks >= state.roundConfig.spikePlantTicks) {
          const position = activeCarrier.position;
          players[activeCarrier.id] = {
            ...activeCarrier,
            hasSpike: false,
            objectiveEquipped: false,
          };
          spike = {
            status: "planted",
            position,
            siteId: site.id,
            planterId: activeCarrier.id,
            progressTicks: 0,
            defuseCheckpointTicks: 0,
            detonateAtTick: state.tick + state.roundConfig.spikeDetonationTicks,
          };
          events.push({
            type: "spikePlanted",
            tick: state.tick,
            playerId: activeCarrier.id,
            siteId: site.id,
            position,
          });
        } else {
          spike = { ...spike, status: "planting", progressTicks };
        }
      } else if (spike.status === "planting") {
        spike = { ...spike, status: "carried", progressTicks: 0 };
      }
    }
  }

  if (spike.status === "planted" || spike.status === "defusing") {
    const position = spike.position!;
    if (state.tick >= (spike.detonateAtTick ?? Number.POSITIVE_INFINITY)) {
      spike = { ...spike, status: "detonated", progressTicks: 0 };
      events.push({ type: "spikeDetonated", tick: state.tick, position });
    } else {
      const defuser = Object.values(players)
        .filter((player) => player.team === "defenders")
        .sort((left, right) => left.id.localeCompare(right.id))
        .find((player) => {
          const command = commandFor(state, inputs, player.id);
          const distance = Math.hypot(
            player.position.x - position.x,
            player.position.y - position.y,
            player.position.z - position.z,
          );
          return (
            command?.buttons.use === true &&
            canInteract(state, player) &&
            distance <= state.roundConfig.spikeDefuseRadiusMeters
          );
      });
      if (defuser) {
        const changedDefuser =
          spike.status === "defusing" && spike.defuserId !== defuser.id;
        const retainedProgressTicks = changedDefuser
          ? spike.progressTicks >= state.roundConfig.spikeDefuseCheckpointTicks
            ? state.roundConfig.spikeDefuseCheckpointTicks
            : 0
          : spike.progressTicks;
        const progressTicks = retainedProgressTicks + 1;
        if (progressTicks >= state.roundConfig.spikeDefuseTicks) {
          spike = {
            ...spike,
            status: "defused",
            defuserId: defuser.id,
            progressTicks: state.roundConfig.spikeDefuseTicks,
          };
          events.push({ type: "spikeDefused", tick: state.tick, playerId: defuser.id });
        } else {
          spike = {
            ...spike,
            status: "defusing",
            defuserId: defuser.id,
            progressTicks,
            defuseCheckpointTicks:
              progressTicks >= state.roundConfig.spikeDefuseCheckpointTicks
                ? state.roundConfig.spikeDefuseCheckpointTicks
                : 0,
          };
        }
      } else if (spike.status === "defusing") {
        const defuseCheckpointTicks =
          spike.progressTicks >= state.roundConfig.spikeDefuseCheckpointTicks
            ? state.roundConfig.spikeDefuseCheckpointTicks
            : 0;
        const { defuserId: _defuserId, ...rest } = spike;
        spike = {
          ...rest,
          status: "planted",
          progressTicks: defuseCheckpointTicks,
          defuseCheckpointTicks,
        };
      }
    }
  }

  return { players, round: { ...state.round, spike }, events };
};
