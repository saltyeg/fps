import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type ClientTransport,
  type ConnectionState,
  type ServerMessage,
} from "@fps/net";
import {
  SIMULATION_HZ,
  createSimulationState,
  type InputCommand,
  type SimulationState,
} from "@fps/shared";
import { NetworkSession } from "./session";

class FakeTransport implements ClientTransport {
  state: ConnectionState = "open";
  readonly sent: ClientMessage[] = [];
  readonly #messageListeners = new Set<(message: ServerMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();

  async connect(): Promise<void> {}
  send(message: ClientMessage): void { this.sent.push(message); }
  onMessage(listener: (message: ServerMessage) => void): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }
  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }
  close(): void { this.state = "closed"; }
  emit(message: ServerMessage): void {
    for (const listener of this.#messageListeners) listener(message);
  }
}

const inputAt = (tick: number): InputCommand => ({
  playerId: "local",
  tick,
  move: { x: 0, y: 0 },
  yaw: 0,
  pitch: 0,
  buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
});

describe("network snapshot baselines", () => {
  it("applies a valid delta based on an older acknowledged full snapshot", () => {
    const transport = new FakeTransport();
    const initial = createSimulationState(["local", "remote"]);
    const session = new NetworkSession(transport, initial.world, "split");
    let latest: SimulationState | undefined;
    session.onState((state) => { latest = state; });
    transport.emit({
      type: "welcome",
      protocolVersion: PROTOCOL_VERSION,
      playerId: "local",
      serverTick: 10,
      simulationHz: SIMULATION_HZ,
      snapshotHz: 25,
      mapName: "split",
    });
    transport.emit({
      type: "snapshot",
      snapshotId: 1,
      baseSnapshotId: 0,
      full: true,
      serverTick: 10,
      randomSeed: initial.randomSeed,
      acknowledgedInputTick: -1,
      round: initial.round,
      players: initial.players,
      removedPlayerIds: [],
    });
    transport.emit({
      type: "snapshot",
      snapshotId: 2,
      baseSnapshotId: 0,
      full: true,
      serverTick: 11,
      randomSeed: initial.randomSeed,
      acknowledgedInputTick: -1,
      round: initial.round,
      players: initial.players,
      removedPlayerIds: [],
    });
    const movedRemote = {
      ...initial.players.remote!,
      position: { ...initial.players.remote!.position, x: 9 },
    };
    transport.emit({
      type: "snapshot",
      snapshotId: 3,
      baseSnapshotId: 1,
      full: false,
      serverTick: 12,
      randomSeed: initial.randomSeed,
      acknowledgedInputTick: -1,
      round: initial.round,
      players: { remote: movedRemote },
      removedPlayerIds: [],
    });

    expect(latest?.players.remote?.position.x).toBe(9);
    session.sendInput(inputAt(12));
    expect(transport.sent.at(-1)).toMatchObject({
      type: "input",
      lastSnapshotId: 3,
    });
  });

  it("applies removed player ids against a retained baseline", () => {
    const transport = new FakeTransport();
    const initial = createSimulationState(["local", "remote"]);
    const session = new NetworkSession(transport, initial.world, "split");
    let latest: SimulationState | undefined;
    session.onState((state) => { latest = state; });
    transport.emit({
      type: "welcome",
      protocolVersion: PROTOCOL_VERSION,
      playerId: "local",
      serverTick: 2,
      simulationHz: SIMULATION_HZ,
      snapshotHz: 25,
      mapName: "split",
    });
    transport.emit({
      type: "snapshot",
      snapshotId: 1,
      baseSnapshotId: 0,
      full: true,
      serverTick: 2,
      randomSeed: initial.randomSeed,
      acknowledgedInputTick: -1,
      round: initial.round,
      players: initial.players,
      removedPlayerIds: [],
    });
    transport.emit({
      type: "snapshot",
      snapshotId: 2,
      baseSnapshotId: 1,
      full: false,
      serverTick: 3,
      randomSeed: initial.randomSeed,
      acknowledgedInputTick: -1,
      round: initial.round,
      players: {},
      removedPlayerIds: ["remote"],
    });
    expect(latest?.players.remote).toBeUndefined();
  });

  it("renders remote players from the 100 ms interpolation buffer", () => {
    const transport = new FakeTransport();
    const initial = createSimulationState(["local", "remote"]);
    const session = new NetworkSession(transport, initial.world, "split");
    transport.emit({
      type: "welcome",
      protocolVersion: PROTOCOL_VERSION,
      playerId: "local",
      serverTick: 0,
      simulationHz: SIMULATION_HZ,
      snapshotHz: 25,
      mapName: "split",
    });
    for (const [index, tick] of [0, 4, 8, 12].entries()) {
      transport.emit({
        type: "snapshot",
        snapshotId: index + 1,
        baseSnapshotId: 0,
        full: true,
        serverTick: tick,
        randomSeed: initial.randomSeed,
        acknowledgedInputTick: -1,
        round: initial.round,
        players: {
          ...initial.players,
          remote: {
            ...initial.players.remote!,
            position: { ...initial.players.remote!.position, x: tick },
          },
        },
        removedPlayerIds: [],
      });
    }
    // Latest tick 12 minus the 6.4-tick (100 ms) buffer samples tick 5.6.
    expect(session.interpolatedPlayer("remote")?.position.x).toBeCloseTo(5.6, 6);
  });
});
