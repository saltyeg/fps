import {
  PROTOCOL_VERSION,
  type ClientTransport,
  type ServerMessage,
  type SnapshotMessage,
} from "@fps/net";
import {
  createSimulationState,
  SIMULATION_HZ,
  type InputCommand,
  type PlayerState,
  type SimulationState,
  type SimulationEvent,
  type SimulationWorld,
} from "@fps/shared";
import { reconcilePrediction } from "./prediction";

type SnapshotFrame = Readonly<{
  tick: number;
  players: Readonly<Record<string, PlayerState>>;
}>;

export class NetworkSession {
  playerId?: string;
  status = "CONNECTING";
  #lastSnapshotId = 0;
  #sequence = 0;
  #pendingInputs: InputCommand[] = [];
  readonly #snapshotBaselines = new Map<number, Readonly<Record<string, PlayerState>>>();
  readonly #frames: SnapshotFrame[] = [];
  readonly #stateListeners = new Set<(state: SimulationState) => void>();
  readonly #statusListeners = new Set<(status: string) => void>();
  readonly #eventListeners = new Set<(events: readonly SimulationEvent[]) => void>();
  readonly #world: SimulationWorld;

  constructor(
    readonly transport: ClientTransport,
    world?: SimulationWorld,
    readonly expectedMapName?: string,
  ) {
    this.#world = world ?? createSimulationState([]).world;
    transport.onMessage((message) => this.#receive(message));
    transport.onStateChange((state) => this.#setStatus(state.toUpperCase()));
  }

  async connect(url: string, playerName: string): Promise<void> {
    await this.transport.connect(url);
    this.transport.send({ type: "join", protocolVersion: PROTOCOL_VERSION, playerName });
  }

  sendInput(command: InputCommand): void {
    if (!this.playerId) return;
    this.#pendingInputs.push(command);
    this.transport.send({
      type: "input",
      sequence: this.#sequence++,
      lastSnapshotId: this.#lastSnapshotId,
      command,
    });
  }

  onState(listener: (state: SimulationState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  onStatus(listener: (status: string) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  onEvents(listener: (events: readonly SimulationEvent[]) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  interpolatedPlayer(playerId: string): PlayerState | undefined {
    const latest = this.#frames.at(-1);
    if (!latest) return undefined;
    const targetTick = latest.tick - 0.1 * SIMULATION_HZ;
    const afterIndex = this.#frames.findIndex((frame) => frame.tick >= targetTick);
    const after = afterIndex >= 0 ? this.#frames[afterIndex] : latest;
    const before = afterIndex > 0 ? this.#frames[afterIndex - 1] : after;
    const afterPlayer = after?.players[playerId];
    const beforePlayer = before?.players[playerId] ?? afterPlayer;
    if (!afterPlayer || !beforePlayer || !after || !before) return afterPlayer;
    const span = Math.max(1, after.tick - before.tick);
    const alpha = Math.min(1, Math.max(0, (targetTick - before.tick) / span));
    return {
      ...afterPlayer,
      position: {
        x: beforePlayer.position.x + (afterPlayer.position.x - beforePlayer.position.x) * alpha,
        y: beforePlayer.position.y + (afterPlayer.position.y - beforePlayer.position.y) * alpha,
        z: beforePlayer.position.z + (afterPlayer.position.z - beforePlayer.position.z) * alpha,
      },
    };
  }

  #receive(message: ServerMessage): void {
    if (message.type === "welcome") {
      if (this.expectedMapName && message.mapName !== this.expectedMapName) {
        this.#setStatus(`MAP MISMATCH · SERVER ${message.mapName}`);
        this.transport.close();
        return;
      }
      this.playerId = message.playerId;
      this.#setStatus(
        `LAN · ${message.playerId} · ${message.simulationHz} HZ · ${message.mapName.toUpperCase()}`,
      );
      return;
    }
    if (message.type === "snapshot") {
      this.#applySnapshot(message);
      return;
    }
    if (message.type === "events") {
      for (const listener of this.#eventListeners) listener(message.events);
      return;
    }
    if (message.type === "error") this.#setStatus(`ERROR · ${message.code}`);
  }

  #applySnapshot(message: SnapshotMessage): void {
    if (message.snapshotId <= this.#lastSnapshotId) return;
    const baseline = message.full
      ? {}
      : this.#snapshotBaselines.get(message.baseSnapshotId);
    if (!baseline) return;
    const authoritativePlayers: Record<string, PlayerState> = { ...baseline };
    for (const id of message.removedPlayerIds) delete authoritativePlayers[id];
    Object.assign(authoritativePlayers, message.players);
    this.#snapshotBaselines.set(message.snapshotId, authoritativePlayers);
    while (this.#snapshotBaselines.size > 64) {
      const oldest = Math.min(...this.#snapshotBaselines.keys());
      this.#snapshotBaselines.delete(oldest);
    }
    this.#lastSnapshotId = message.snapshotId;
    this.#pendingInputs = this.#pendingInputs.filter(
      (command) =>
        command.tick > message.acknowledgedInputTick && command.tick >= message.serverTick,
    );
    const base = createSimulationState([]);
    const authoritative: SimulationState = {
      ...base,
      tick: message.serverTick,
      randomSeed: message.randomSeed,
      players: authoritativePlayers,
      round: message.round,
      world: this.#world,
      events: [],
    };
    this.#frames.push({ tick: message.serverTick, players: authoritativePlayers });
    if (this.#frames.length > 32) this.#frames.shift();
    if (!this.playerId) return;
    const predicted = reconcilePrediction(
      authoritative,
      this.playerId,
      this.#pendingInputs,
    );
    for (const listener of this.#stateListeners) listener(predicted);
  }

  #setStatus(status: string): void {
    this.status = status;
    for (const listener of this.#statusListeners) listener(status);
  }
}
