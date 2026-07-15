import { describe, expect, it } from "vitest";
import {
  computeShotDirection,
  createSimulationState,
  damageAtDistance,
  activeWeapon,
  stepSimulation,
  weaponDefinition,
  type InputCommand,
  type SimulationState,
} from "./index";

const firingCommand = (state: SimulationState, pitch: number): InputCommand => ({
  playerId: "shooter",
  tick: state.tick,
  move: { x: 0, y: 0 },
  yaw: 0,
  pitch,
  buttons: { fire: true, jump: false, crouch: false, walk: false, use: false },
});

const duel = (): SimulationState => {
  const initial = createSimulationState(["shooter", "target"]);
  return {
    ...initial,
    world: { ...initial.world, obstacles: [] },
    players: {
      shooter: {
        ...initial.players.shooter!,
        position: { x: 0, y: 0, z: 0 },
        spawnPosition: { x: 0, y: 0, z: 0 },
      },
      target: {
        ...initial.players.target!,
        position: { x: 0, y: 0, z: 10 },
        spawnPosition: { x: 0, y: 0, z: 10 },
      },
    },
  };
};

const angularOffsetDegrees = (direction: { x: number; y: number; z: number }): number =>
  Math.acos(Math.max(-1, Math.min(1, direction.z))) * (180 / Math.PI);

describe("deterministic hitscan combat", () => {
  it("applies Vandal headshot damage through the head hitbox", () => {
    const initial = duel();
    const pitchToHead = -Math.atan2(0.02, 10);
    const state = stepSimulation(initial, [firingCommand(initial, pitchToHead)]);
    expect(state.players.target?.alive).toBe(false);
    expect(state.players.target?.health).toBe(0);
    expect(state.events.some((event) => event.type === "hit" && event.region === "head")).toBe(true);
    expect(state.events.some((event) => event.type === "kill")).toBe(true);
  });

  it("uses the weapon damage bands for body and leg damage", () => {
    const vandal = weaponDefinition("vandal");
    expect(damageAtDistance(vandal, 10)).toMatchObject({ head: 160, body: 40, legs: 34 });
    expect(damageAtDistance(vandal, 80).body).toBe(40);
  });

  it("uses the measured Sheriff sidearm stats", () => {
    const sheriff = weaponDefinition("sheriff");
    expect(sheriff).toMatchObject({
      slot: "secondary",
      cost: 800,
      fireRateRoundsPerSecond: 4,
      magazineSize: 6,
      reserveAmmo: 24,
      firstShotSpreadDegrees: 0.25,
    });
    expect(damageAtDistance(sheriff, 30)).toMatchObject({
      head: 159,
      body: 55,
      legs: 46,
    });
    expect(damageAtDistance(sheriff, 31)).toMatchObject({
      head: 145,
      body: 50,
      legs: 42,
    });
  });

  it("swings the always-owned knife at melee range without consuming ammo", () => {
    let state = duel();
    state = {
      ...state,
      players: {
        ...state.players,
        target: {
          ...state.players.target!,
          position: { x: 0, y: 0, z: 2 },
          spawnPosition: { x: 0, y: 0, z: 2 },
        },
      },
    };
    state = stepSimulation(state, [{
      ...firingCommand(state, 0),
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
      equip: "knife",
    }]);
    state = stepSimulation(state, [firingCommand(state, Math.atan2(0.6, 2))]);

    expect(state.players.target?.health).toBe(50);
    expect(state.players.shooter?.loadout.knife.magazineAmmo).toBe(1);
  });

  it("produces identical recoil directions from identical state", () => {
    const player = duel().players.shooter!;
    const vandal = weaponDefinition("vandal");
    expect(computeShotDirection(player, vandal, 17)).toEqual(
      computeShotDirection(player, vandal, 17),
    );
    const laterSpray = {
      ...player,
      loadout: {
        ...player.loadout,
        primary: { ...player.loadout.primary!, sprayIndex: 5 },
      },
    };
    expect(computeShotDirection(laterSpray, vandal, 17)).not.toEqual(
      computeShotDirection(player, vandal, 17),
    );
    expect(computeShotDirection(player, vandal, 17, 123)).not.toEqual(
      computeShotDirection(player, vandal, 17, 456),
    );
  });

  it("does not add movement spread below the 27.5% accuracy deadzone", () => {
    const player = duel().players.shooter!;
    const vandal = weaponDefinition("vandal");
    const belowDeadzone = { ...player, velocity: { x: 1, y: 0, z: 0 } };
    const aboveDeadzone = { ...player, velocity: { x: 3, y: 0, z: 0 } };
    expect(computeShotDirection(belowDeadzone, vandal, 23)).toEqual(
      computeShotDirection(player, vandal, 23),
    );
    expect(computeShotDirection(aboveDeadzone, vandal, 23)).not.toEqual(
      computeShotDirection(player, vandal, 23),
    );
  });

  it("improves first-shot accuracy while crouched and penalizes movement and air time", () => {
    const player = duel().players.shooter!;
    const vandal = weaponDefinition("vandal");
    const tick = 23;
    const standingOffset = angularOffsetDegrees(computeShotDirection(player, vandal, tick));
    const crouchedOffset = angularOffsetDegrees(
      computeShotDirection({ ...player, crouchAlpha: 1 }, vandal, tick),
    );
    const movingOffset = angularOffsetDegrees(
      computeShotDirection(
        { ...player, velocity: { x: 5.4, y: 0, z: 0 } },
        vandal,
        tick,
      ),
    );
    const airborneOffset = angularOffsetDegrees(
      computeShotDirection({ ...player, grounded: false }, vandal, tick),
    );
    const noclipOffset = angularOffsetDegrees(
      computeShotDirection({ ...player, grounded: false, noclip: true }, vandal, tick),
    );

    expect(crouchedOffset).toBeLessThan(standingOffset);
    expect(movingOffset).toBeGreaterThan(standingOffset);
    expect(airborneOffset).toBeGreaterThan(standingOffset);
    expect(noclipOffset).toBeCloseTo(standingOffset, 8);
  });

  it("uses walking-like weapon spread while attached to a rope", () => {
    const state = duel();
    const player = state.players.shooter!;
    const vandal = weaponDefinition("vandal");
    const standing = computeShotDirection(player, vandal, 31);
    const onRope = computeShotDirection({ ...player, ropeId: "mid-vent" }, vandal, 31);
    expect(onRope).not.toEqual(standing);
  });

  it("respawns a killed player after the configured local-play delay", () => {
    let state = duel();
    state = stepSimulation(state, [firingCommand(state, -Math.atan2(0.02, 10))]);
    expect(state.players.target?.alive).toBe(false);
    for (let tick = 0; tick < state.combatConfig.respawnTicks; tick += 1) {
      state = stepSimulation(state, []);
    }
    expect(state.players.target?.alive).toBe(true);
    expect(state.players.target?.health).toBe(100);
    expect(state.players.target?.position).toEqual(state.players.target?.spawnPosition);
  });

  it("does not damage a target through deterministic map collision", () => {
    const initial = duel();
    const columns = 20;
    const rows = 20;
    const heights = Float32Array.from({ length: columns * rows }, (_, index) => {
      const row = Math.floor(index / columns);
      return row === 10 ? 3 : 0;
    });
    const withWall: SimulationState = {
      ...initial,
      world: {
        floorHeight: 0,
        bounds: {
          min: { x: -5, y: -2, z: -5 },
          max: { x: 15, y: 8, z: 15 },
        },
        obstacles: [],
        bombSites: [],
        ropes: [],
        heightfield: {
          originX: -5,
          originZ: -5,
          cellSize: 1,
          columns,
          rows,
          heights,
        },
      },
    };
    const state = stepSimulation(withWall, [firingCommand(withWall, 0)]);
    expect(state.players.target?.health).toBe(100);
    expect(state.events.some((event) => event.type === "hit")).toBe(false);
    const shot = state.events.find((event) => event.type === "shot");
    expect(shot?.type === "shot" ? shot.end.z : Infinity).toBeLessThan(6);
  });

  it("requires trigger release between semi-automatic shots", () => {
    const initial = duel();
    const ghost = weaponDefinition("ghost");
    let state: SimulationState = {
      ...initial,
      players: {
        ...initial.players,
        shooter: {
          ...initial.players.shooter!,
          loadout: {
            ...initial.players.shooter!.loadout,
            secondary: {
              ...initial.players.shooter!.loadout.secondary,
              weaponId: ghost.id,
              magazineAmmo: ghost.magazineSize,
              reserveAmmo: ghost.reserveAmmo,
            },
            activeSlot: "secondary",
          },
        },
      },
    };
    const held = (): InputCommand => firingCommand(state, 0);
    state = stepSimulation(state, [held()]);
    expect(state.players.shooter && activeWeapon(state.players.shooter).magazineAmmo).toBe(ghost.magazineSize - 1);
    for (let tick = 0; tick < 16; tick += 1) state = stepSimulation(state, [held()]);
    expect(state.players.shooter && activeWeapon(state.players.shooter).magazineAmmo).toBe(ghost.magazineSize - 1);
    state = stepSimulation(state, []);
    state = stepSimulation(state, [held()]);
    expect(state.players.shooter && activeWeapon(state.players.shooter).magazineAmmo).toBe(ghost.magazineSize - 2);
  });

  it("continues firing an automatic weapon while the trigger is held", () => {
    let state = duel();
    const startingAmmo = activeWeapon(state.players.shooter!).magazineAmmo;
    for (let tick = 0; tick < 20; tick += 1) {
      state = stepSimulation(state, [firingCommand(state, 0)]);
    }
    expect(state.players.shooter && activeWeapon(state.players.shooter).magazineAmmo).toBeLessThan(startingAmmo - 1);
  });
});
