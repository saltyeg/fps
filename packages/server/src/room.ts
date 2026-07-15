import {
  SIMULATION_HZ,
  createPlayerState,
  createSimulationState,
  stepSimulation,
  type InputCommand,
  type PlayerState,
  type SimulationState,
  type SimulationEvent,
  type SimulationWorld,
  type Vec3,
  heightfieldCapsuleGround,
} from "@fps/shared";
import type { SnapshotMessage } from "@fps/net";
import type { RuntimeSpawn } from "./map";

export const SNAPSHOT_HZ = 25;
const FULL_SNAPSHOT_INTERVAL = 50;
const MAX_INPUT_AGE_TICKS = SIMULATION_HZ;

type PeerSnapshotState = {
  acknowledgedSnapshotId: number;
  baselines: Map<number, Map<string, string>>;
};

export type RoomOptions = Readonly<{
  world?: SimulationWorld;
  spawns?: Readonly<Record<PlayerState["team"], readonly RuntimeSpawn[]>>;
}>;

type PlayerHistoryFrame = Readonly<{
  tick: number;
  players: Readonly<Record<string, PlayerState>>;
}>;

const coalesceDueInputs = (
  queue: Map<number, InputCommand>,
  serverTick: number,
): Readonly<{ command: InputCommand; acknowledgedTick: number }> | undefined => {
  const due = [...queue.values()]
    .filter((command) => command.tick <= serverTick)
    .sort((left, right) => left.tick - right.tick);
  const latest = due.at(-1);
  if (!latest) return undefined;
  for (const command of due) queue.delete(command.tick);
  let latestBuy: InputCommand["buy"];
  let latestEquip: InputCommand["equip"];
  for (let index = due.length - 1; index >= 0; index -= 1) {
    if (due[index]?.buy) {
      latestBuy = due[index]!.buy;
      break;
    }
  }
  for (let index = due.length - 1; index >= 0; index -= 1) {
    if (due[index]?.equip) {
      latestEquip = due[index]!.equip;
      break;
    }
  }
  return {
    acknowledgedTick: latest.tick,
    command: {
      ...latest,
      // Client command ticks are prediction/ack identifiers. The authoritative
      // simulation executes a late command at its current fixed tick.
      tick: serverTick,
      buttons: {
        ...latest.buttons,
        fire: due.some((command) => command.buttons.fire),
        jump: due.some((command) => command.buttons.jump),
        use: due.some((command) => command.buttons.use),
      },
      ...(due.filter((command) => command.noclipToggle).length % 2 === 1
        ? { noclipToggle: true }
        : {}),
      ...(latestBuy ? { buy: latestBuy } : {}),
      ...(latestEquip ? { equip: latestEquip } : {}),
    },
  };
};

export class AuthoritativeRoom {
  state: SimulationState = createSimulationState([]);
  readonly #inputs = new Map<string, Map<number, InputCommand>>();
  readonly #acknowledgedInputTick = new Map<string, number>();
  readonly #snapshotState = new Map<string, PeerSnapshotState>();
  readonly #playerHistory: PlayerHistoryFrame[] = [];
  #nextPlayerNumber = 1;
  #nextSnapshotId = 1;
  readonly #spawns?: RoomOptions["spawns"];

  constructor(options: RoomOptions = {}) {
    this.#spawns = options.spawns;
    this.state = {
      ...this.state,
      ...(options.world ? { world: options.world } : {}),
      round: { ...this.state.round, enabled: true },
    };
  }

  addPlayer(displayName?: string): string {
    const playerId = `player-${this.#nextPlayerNumber++}`;
    const attackers = Object.values(this.state.players).filter(
      (player) => player.team === "attackers",
    ).length;
    const defenders = Object.keys(this.state.players).length - attackers;
    const team = attackers <= defenders ? "attackers" : "defenders";
    const teammates = Object.values(this.state.players).filter(
      (player) => player.team === team,
    ).length;
    const configured = this.#spawns?.[team];
    const base = configured && configured.length > 0
      ? configured[teammates % configured.length]
      : undefined;
    const lane = Math.floor(Object.keys(this.state.players).length / 2) * 2;
    const candidate = base
      ? {
          x: base.position.x + Math.floor(teammates / configured!.length) * 0.9,
          y: base.position.y,
          z: base.position.z,
        }
      : team === "attackers"
        ? { x: lane, y: 0, z: -5 }
        : { x: lane, y: 0, z: 7 };
    const ground = this.state.world.heightfield
      ? heightfieldCapsuleGround(
          this.state.world.heightfield,
          candidate.x,
          candidate.z,
          this.state.movementConfig.capsuleRadiusMeters,
        )
      : undefined;
    const spawn = { ...candidate, y: ground ?? candidate.y };
    const created = createPlayerState(playerId, team, spawn, displayName ?? playerId);
    this.state = {
      ...this.state,
      players: {
        ...this.state.players,
        [playerId]: { ...created, yaw: base?.yaw ?? (team === "defenders" ? Math.PI : 0) },
      },
    };
    this.#inputs.set(playerId, new Map());
    this.#acknowledgedInputTick.set(playerId, -1);
    return playerId;
  }

  removePlayer(playerId: string): void {
    const players = { ...this.state.players };
    delete players[playerId];
    this.state = { ...this.state, players };
    this.#inputs.delete(playerId);
    this.#acknowledgedInputTick.delete(playerId);
    this.#snapshotState.delete(playerId);
  }

  acknowledgeSnapshot(playerId: string, snapshotId: number): boolean {
    const state = this.#snapshotState.get(playerId);
    if (!state?.baselines.has(snapshotId)) return false;
    if (snapshotId > state.acknowledgedSnapshotId) {
      state.acknowledgedSnapshotId = snapshotId;
    }
    return true;
  }

  queueInput(playerId: string, command: InputCommand): boolean {
    if (!this.state.players[playerId]) return false;
    if (command.playerId !== playerId) return false;
    if (
      command.tick < this.state.tick - MAX_INPUT_AGE_TICKS ||
      command.tick > this.state.tick + SIMULATION_HZ * 2
    ) {
      return false;
    }
    this.#inputs.get(playerId)?.set(command.tick, command);
    return true;
  }

  step(): readonly SimulationEvent[] {
    const commands: InputCommand[] = [];
    for (const playerId of Object.keys(this.state.players).sort()) {
      const queue = this.#inputs.get(playerId);
      const due = queue ? coalesceDueInputs(queue, this.state.tick) : undefined;
      if (due) {
        commands.push(due.command);
        this.#acknowledgedInputTick.set(playerId, due.acknowledgedTick);
      }
      if (queue) {
        for (const tick of queue.keys()) {
          if (tick < this.state.tick - MAX_INPUT_AGE_TICKS) queue.delete(tick);
        }
      }
    }
    this.state = stepSimulation(this.state, commands);
    this.#playerHistory.push({ tick: this.state.tick, players: { ...this.state.players } });
    while (this.#playerHistory.length > SIMULATION_HZ + 1) this.#playerHistory.shift();
    return this.state.events;
  }

  /**
   * Returns the authoritative hitbox state at or immediately before a client-view
   * tick. This is the server-only seam for future hitscan lag compensation; it
   * deliberately keeps rewind/history out of the transport and shared state.
   */
  playerStateAtOrBefore(tick: number): PlayerHistoryFrame | undefined {
    if (tick < this.state.tick - SIMULATION_HZ || tick > this.state.tick) return undefined;
    for (let index = this.#playerHistory.length - 1; index >= 0; index -= 1) {
      const frame = this.#playerHistory[index];
      if (frame && frame.tick <= tick) return frame;
    }
    return undefined;
  }

  snapshotFor(playerId: string): SnapshotMessage {
    let peer = this.#snapshotState.get(playerId);
    if (!peer) {
      peer = { acknowledgedSnapshotId: 0, baselines: new Map() };
      this.#snapshotState.set(playerId, peer);
    }
    const snapshotId = this.#nextSnapshotId++;
    const baseline = peer.baselines.get(peer.acknowledgedSnapshotId);
    const full = !baseline || snapshotId % FULL_SNAPSHOT_INTERVAL === 0;
    const currentJson = new Map<string, string>();
    const players: Record<string, PlayerState> = {};
    for (const [id, player] of Object.entries(this.state.players)) {
      const serialized = JSON.stringify(player);
      currentJson.set(id, serialized);
      if (full || baseline?.get(id) !== serialized) players[id] = player;
    }
    const removedPlayerIds = full
      ? []
      : [...(baseline?.keys() ?? [])].filter((id) => !currentJson.has(id));
    const message: SnapshotMessage = {
      type: "snapshot",
      snapshotId,
      baseSnapshotId: full ? 0 : peer.acknowledgedSnapshotId,
      full,
      serverTick: this.state.tick,
      randomSeed: this.state.randomSeed,
      acknowledgedInputTick: this.#acknowledgedInputTick.get(playerId) ?? -1,
      round: this.state.round,
      players,
      removedPlayerIds,
    };
    peer.baselines.set(snapshotId, currentJson);
    while (peer.baselines.size > 64) {
      const oldest = Math.min(...peer.baselines.keys());
      peer.baselines.delete(oldest);
    }
    return message;
  }
}
