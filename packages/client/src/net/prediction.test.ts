import { describe, expect, it } from "vitest";
import {
  createSimulationState,
  stepSimulation,
  type InputCommand,
  type SimulationState,
} from "@fps/shared";
import { predictClientStep, reconcilePrediction } from "./prediction";

const commandFor = (state: SimulationState): InputCommand => ({
  playerId: "local",
  tick: state.tick,
  move: state.tick < 12 ? { x: 1, y: 0.2 } : { x: -1, y: 0 },
  yaw: 0.15,
  pitch: 0,
  buttons: {
    fire: false,
    jump: state.tick === 4,
    crouch: state.tick > 14,
    walk: false,
    use: false,
  },
});

describe("prediction reconciliation", () => {
  it("replays unacknowledged inputs to exactly recover the predicted state", () => {
    let authoritative = createSimulationState(["local"]);
    const inputs: InputCommand[] = [];
    for (let tick = 0; tick < 20; tick += 1) {
      const command = commandFor(authoritative);
      inputs.push(command);
      authoritative = stepSimulation(authoritative, [command]);
    }

    let snapshot = createSimulationState(["local"]);
    for (const command of inputs.slice(0, 10)) snapshot = stepSimulation(snapshot, [command]);
    expect(reconcilePrediction(snapshot, "local", inputs.slice(10), 0)).toEqual(authoritative);
  });

  it("replays exactly against the shared deterministic map collision", () => {
    const makeState = (): SimulationState => {
      const state = createSimulationState(["local"]);
      const columns = 24;
      const rows = 24;
      return {
        ...state,
        world: {
          floorHeight: 0,
          bounds: state.world.bounds,
          obstacles: [],
          bombSites: [],
          ropes: [],
          heightfield: {
            originX: -12,
            originZ: -12,
            cellSize: 1,
            columns,
            rows,
            heights: Float32Array.from({ length: columns * rows }, (_, index) =>
              index % columns >= 13 ? 2 : 0,
            ),
          },
        },
      };
    };
    let authoritative = makeState();
    const inputs: InputCommand[] = [];
    for (let tick = 0; tick < 40; tick += 1) {
      const command: InputCommand = {
        ...commandFor(authoritative),
        move: { x: 1, y: 0 },
        buttons: {
          fire: false,
          jump: false,
          crouch: false,
          walk: false,
          use: false,
        },
      };
      inputs.push(command);
      authoritative = stepSimulation(authoritative, [command]);
    }
    let snapshot = makeState();
    for (const command of inputs.slice(0, 20)) snapshot = stepSimulation(snapshot, [command]);
    const reconciled = reconcilePrediction(snapshot, "local", inputs.slice(20), 0);
    expect(reconciled).toEqual(authoritative);
    expect(reconciled.players.local?.position.x).toBeLessThan(1);
  });

  it("predicts responsive local mechanics without predicting server-owned hit or economy state", () => {
    const base = createSimulationState(["local", "remote"]);
    const state: SimulationState = {
      ...base,
      world: { ...base.world, obstacles: [] },
      players: {
        local: {
          ...base.players.local!,
          position: { x: 0, y: 0, z: 0 },
          credits: 800,
        },
        remote: {
          ...base.players.remote!,
          position: { x: 0, y: 0, z: 10 },
          spawnPosition: { x: 0, y: 0, z: 10 },
        },
      },
    };
    const fire: InputCommand = {
      playerId: "local",
      tick: state.tick,
      move: { x: 0, y: 0 },
      yaw: 0,
      pitch: -Math.atan2(0.02, 10),
      buttons: { fire: true, jump: false, crouch: false, walk: false, use: false },
    };
    expect(stepSimulation(state, [fire]).players.remote?.alive).toBe(false);
    const predictedShot = predictClientStep(state, "local", fire);
    expect(predictedShot.players.remote?.health).toBe(100);
    expect(predictedShot.events.some((event) => event.type === "hit")).toBe(false);

    const buyState: SimulationState = {
      ...state,
      round: { ...state.round, enabled: true, phase: "buy", phaseEndsAtTick: 100 },
    };
    const buyAndMove: InputCommand = {
      ...fire,
      move: { x: 1, y: 0 },
      buttons: { ...fire.buttons, fire: false },
      buy: { weaponId: "ghost" },
    };
    const predicted = predictClientStep(buyState, "local", buyAndMove);
    expect(predicted.players.local?.position.x).toBeLessThan(0);
    expect(predicted.players.local?.credits).toBe(800);
    expect(predicted.players.local?.loadout.primary?.weaponId).toBe("vandal");
    expect(predicted.players.remote?.health).toBe(100);
    expect(predicted.round).toEqual(buyState.round);
    expect(predicted.events.some((event) => event.type === "buyResult")).toBe(false);
  });

  it("predicts noclip flight through the shared simulation", () => {
    const state = createSimulationState(["local"]);
    const command: InputCommand = {
      ...commandFor(state),
      move: { x: 0, y: 1 },
      verticalMove: 1,
      noclipToggle: true,
      buttons: { ...commandFor(state).buttons, jump: false },
    };
    const predicted = predictClientStep(state, "local", command);
    const authoritative = stepSimulation(state, [command]);
    expect(predicted.players.local?.noclip).toBe(true);
    expect(predicted.players.local?.position).toEqual(
      authoritative.players.local?.position,
    );
  });
});
