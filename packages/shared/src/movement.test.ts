import { describe, expect, it } from "vitest";
import {
  FIXED_DELTA_SECONDS,
  createSimulationState,
  playerHorizontalSpeed,
  stepSimulation,
  type InputCommand,
  type PlayerButtons,
  type SimulationState,
} from "./index";

const buttons = (overrides: Partial<PlayerButtons> = {}): PlayerButtons => ({
  fire: false,
  jump: false,
  crouch: false,
  walk: false,
  use: false,
  ...overrides,
});

const command = (
  state: SimulationState,
  move = { x: 1, y: 0 },
  buttonOverrides: Partial<PlayerButtons> = {},
): InputCommand => ({
  playerId: "local",
  tick: state.tick,
  move,
  yaw: 0,
  pitch: 0,
  buttons: buttons(buttonOverrides),
});

const runTicks = (
  initial: SimulationState,
  count: number,
  inputForState: (state: SimulationState) => InputCommand,
): SimulationState => {
  let state = initial;
  for (let index = 0; index < count; index += 1) {
    state = stepSimulation(state, [inputForState(state)]);
  }
  return state;
};

describe("character movement", () => {
  it("maps D to camera-right and A to camera-left at yaw zero", () => {
    const initial = createSimulationState();
    const dState = runTicks(initial, 8, (current) =>
      command(current, { x: 1, y: 0 }),
    );
    const aState = runTicks(initial, 8, (current) =>
      command(current, { x: -1, y: 0 }),
    );

    // At yaw zero the right-handed camera faces +Z, making screen-right -X.
    expect(dState.players.local?.position.x).toBeLessThan(
      initial.players.local?.position.x ?? 0,
    );
    expect(aState.players.local?.position.x).toBeGreaterThan(
      initial.players.local?.position.x ?? 0,
    );
  });

  it("releases from a full rifle strafe with a short stopping distance", () => {
    let state = runTicks(createSimulationState(), 40, (current) => command(current));
    const startX = state.players.local?.position.x ?? 0;
    let stopTicks = 0;
    while ((state.players.local && playerHorizontalSpeed(state.players.local) > 0) && stopTicks < 30) {
      state = stepSimulation(state, [command(state, { x: 0, y: 0 })]);
      stopTicks += 1;
    }

    const player = state.players.local;
    expect(player).toBeDefined();
    expect(Math.abs((player?.position.x ?? 0) - startX)).toBeLessThan(0.35);
    // The measured curve reaches mathematical rest around 135 ms. At 64 Hz the
    // first representable full-rest sample is quantized to at most 10 ticks.
    expect(stopTicks * FIXED_DELTA_SECONDS).toBeLessThanOrEqual(0.15625);
  });

  it("counter-strafes at least as quickly as releasing", () => {
    const accelerated = runTicks(createSimulationState(), 40, (current) => command(current));
    const startX = accelerated.players.local?.position.x ?? 0;
    let released = accelerated;
    let countered = accelerated;
    let releaseTicks = 0;
    let counterTicks = 0;

    while (released.players.local && playerHorizontalSpeed(released.players.local) > 0) {
      released = stepSimulation(released, [command(released, { x: 0, y: 0 })]);
      releaseTicks += 1;
    }
    while (countered.players.local && countered.players.local.velocity.x < 0) {
      countered = stepSimulation(countered, [command(countered, { x: -1, y: 0 })]);
      counterTicks += 1;
    }

    expect(counterTicks).toBeLessThanOrEqual(releaseTicks);
    expect(Math.abs((countered.players.local?.position.x ?? 0) - startX)).toBeLessThan(0.35);
  });

  it("shrinks and slows the capsule while crouching", () => {
    const state = runTicks(createSimulationState(), 40, (current) =>
      command(current, { x: 1, y: 0 }, { crouch: true }),
    );
    const player = state.players.local;
    expect(player?.crouchAlpha).toBe(1);
    expect(player?.capsuleHeight).toBeCloseTo(
      state.movementConfig.crouchedCapsuleHeightMeters,
      5,
    );
    expect(player && playerHorizontalSpeed(player)).toBeLessThanOrEqual(
      state.movementConfig.crouchSpeedMetersPerSecond,
    );
  });

  it("applies the tagged speed cap for its configured duration, then recovers", () => {
    const initial = createSimulationState();
    const taggedInitial: SimulationState = {
      ...initial,
      players: {
        ...initial.players,
        local: {
          ...initial.players.local!,
          tagTicksRemaining: initial.movementConfig.tagDurationTicks,
        },
      },
    };
    const comparisonTicks = Math.floor(initial.movementConfig.tagDurationTicks / 2);
    const tagged = runTicks(taggedInitial, comparisonTicks, (current) => command(current));
    const untagged = runTicks(initial, comparisonTicks, (current) => command(current));

    expect(tagged.players.local && playerHorizontalSpeed(tagged.players.local)).toBeLessThan(
      (untagged.players.local && playerHorizontalSpeed(untagged.players.local)) || 0,
    );
    expect(tagged.players.local && playerHorizontalSpeed(tagged.players.local)).toBeLessThanOrEqual(
      initial.movementConfig.runSpeedMetersPerSecond *
        initial.movementConfig.tagSpeedMultiplier,
    );

    const recovered = runTicks(
      tagged,
      initial.movementConfig.tagDurationTicks - comparisonTicks + 24,
      (current) => command(current),
    );
    expect(recovered.players.local?.tagTicksRemaining).toBe(0);
    expect(recovered.players.local && playerHorizontalSpeed(recovered.players.local)).toBeCloseTo(
      initial.movementConfig.runSpeedMetersPerSecond,
      5,
    );
  });

  it("allows much less acceleration in the air than on the ground", () => {
    let state = stepSimulation(createSimulationState(), [
      command(createSimulationState(), { x: 0, y: 0 }, { jump: true }),
    ]);
    const airborneStartSpeed = state.players.local
      ? playerHorizontalSpeed(state.players.local)
      : 0;
    state = runTicks(state, 8, (current) => command(current));
    const airborneEndSpeed = state.players.local
      ? playerHorizontalSpeed(state.players.local)
      : 0;
    expect(airborneEndSpeed - airborneStartSpeed).toBeLessThan(0.6);
  });

  it("reaches the measured 1.2 meter jump apex", () => {
    let state = stepSimulation(createSimulationState(), [
      command(createSimulationState(), { x: 0, y: 0 }, { jump: true }),
    ]);
    let apex = state.players.local?.position.y ?? 0;
    while (!state.players.local?.grounded && state.tick < 100) {
      state = stepSimulation(state, [command(state, { x: 0, y: 0 })]);
      apex = Math.max(apex, state.players.local?.position.y ?? 0);
    }
    expect(apex).toBeCloseTo(1.2, 2);
  });

  it("produces identical states for identical input sequences", () => {
    const replay = (): SimulationState =>
      runTicks(createSimulationState(), 80, (current) =>
        command(
          current,
          current.tick < 30 ? { x: 1, y: 0.25 } : { x: -1, y: 0 },
          { jump: current.tick === 10, crouch: current.tick > 45 },
        ),
      );
    expect(replay()).toEqual(replay());
  });

  it("toggles noclip and flies through world collision deterministically", () => {
    let state = createSimulationState();
    state = stepSimulation(state, [{
      ...command(state, { x: 0, y: 1 }),
      noclipToggle: true,
      verticalMove: 1,
    }]);
    state = runTicks(state, 160, (current) => ({
      ...command(current, { x: 0, y: 1 }),
      verticalMove: 1,
    }));

    const player = state.players.local;
    expect(player?.noclip).toBe(true);
    expect(player?.position.y).toBeGreaterThan(state.world.bounds.max.y);
    expect(player?.position.z).toBeGreaterThan(state.world.bounds.max.z);

    state = stepSimulation(state, [{
      ...command(state, { x: 0, y: 0 }),
      noclipToggle: true,
    }]);
    expect(state.players.local?.noclip).toBe(false);
  });

  it("attaches to a nearby rope and climbs vertically at fixed speed", () => {
    const initial = createSimulationState();
    let state: SimulationState = {
      ...initial,
      world: {
        ...initial.world,
        ropes: [{
          id: "mid-vent",
          x: initial.players.local!.position.x,
          z: initial.players.local!.position.z,
          minimumY: 0,
          maximumY: 6,
          radius: 0.75,
        }],
      },
    };
    state = runTicks(state, 64, (current) =>
      command(current, { x: 0, y: 1 }, { use: true }),
    );

    const player = state.players.local!;
    expect(player.ropeId).toBe("mid-vent");
    expect(player.position.y).toBeCloseTo(state.movementConfig.ropeClimbSpeedMetersPerSecond, 4);
    expect(player.position.x).toBe(initial.players.local!.position.x);
    expect(player.position.z).toBe(initial.players.local!.position.z);

    state = stepSimulation(state, [command(state, { x: 0, y: 0 })]);
    expect(state.players.local?.ropeId).toBeUndefined();
  });
});
