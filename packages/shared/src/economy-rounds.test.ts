import { describe, expect, it } from "vitest";
import {
  createPlayerState,
  createSimulationState,
  stepSimulation,
  type InputCommand,
  type SimulationState,
} from "./index";

const command = (
  state: SimulationState,
  playerId: string,
  weaponId: string,
): InputCommand => ({
  playerId,
  tick: state.tick,
  move: { x: 0, y: 0 },
  yaw: 0,
  pitch: 0,
  buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
  buy: { weaponId },
});

const enabledDuel = (): SimulationState => {
  const state = createSimulationState(["attacker", "defender"]);
  return { ...state, round: { ...state.round, enabled: true } };
};

const plantedDuel = (): SimulationState => {
  let state = stepSimulation(enabledDuel(), []);
  state = { ...state, tick: state.round.phaseEndsAtTick };
  state = stepSimulation(state, []);
  state = {
    ...state,
    world: {
      ...state.world,
      bombSites: [{
        id: "site-a",
        label: "A",
        vertices: [[-2, -2], [2, -2], [2, 2], [-2, 2]],
        minimumY: -0.5,
        maximumY: 2.5,
      }],
    },
    players: {
      ...state.players,
      attacker: { ...state.players.attacker!, position: { x: 0, y: 0, z: 0 } },
    },
  };
  state = stepSimulation(state, [{
    ...command(state, "attacker", ""),
    buy: undefined,
    equip: "spike",
  }]);
  for (let tick = 0; tick < 4 * 64; tick += 1) {
    state = stepSimulation(state, [{
      ...command(state, "attacker", ""),
      buy: undefined,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: true },
    }]);
  }
  return state;
};

describe("economy", () => {
  it("starts attackers with one shared spike and every player with a knife", () => {
    const state = stepSimulation(enabledDuel(), []);
    const attacker = state.players.attacker!;
    const defender = state.players.defender!;

    expect(attacker.loadout.knife.weaponId).toBe("knife");
    expect(defender.loadout.knife.weaponId).toBe("knife");
    expect(attacker.hasSpike).toBe(true);
    expect(defender.hasSpike).toBe(false);

    const equipped = stepSimulation(state, [{
      ...command(state, "attacker", ""),
      buy: undefined,
      equip: "knife",
    }]);
    expect(equipped.players.attacker?.loadout.activeSlot).toBe("knife");
  });

  it("keeps purchased primary and secondary weapons in separate slots", () => {
    let state = stepSimulation(enabledDuel(), []);
    state = {
      ...state,
      players: {
        ...state.players,
        attacker: { ...state.players.attacker!, credits: 10_000 },
      },
    };

    state = stepSimulation(state, [command(state, "attacker", "sheriff")]);
    state = stepSimulation(state, [command(state, "attacker", "vandal")]);

    expect(state.players.attacker?.loadout.secondary.weaponId).toBe("sheriff");
    expect(state.players.attacker?.loadout.primary?.weaponId).toBe("vandal");
    expect(state.players.attacker?.loadout.activeSlot).toBe("primary");

    state = stepSimulation(state, [
      {
        ...command(state, "attacker", ""),
        buy: undefined,
        equip: "secondary",
      },
    ]);
    expect(state.players.attacker?.loadout.activeSlot).toBe("secondary");
    expect(state.players.attacker?.loadout.primary?.weaponId).toBe("vandal");
  });

  it("spends credits and equips a data-driven weapon during buy phase", () => {
    let state = enabledDuel();
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("buy");
    state = stepSimulation(state, [command(state, "attacker", "ghost")]);
    expect(state.players.attacker?.credits).toBe(300);
    expect(state.players.attacker?.loadout.secondary.weaponId).toBe("ghost");
    expect(state.events).toContainEqual(
      expect.objectContaining({ type: "buyResult", accepted: true, weaponId: "ghost" }),
    );
  });

  it("rejects purchases the player cannot afford", () => {
    let state = stepSimulation(enabledDuel(), []);
    state = stepSimulation(state, [command(state, "attacker", "vandal")]);
    expect(state.players.attacker?.credits).toBe(800);
    expect(state.events).toContainEqual(
      expect.objectContaining({
        type: "buyResult",
        accepted: false,
        reason: "insufficient_credits",
      }),
    );
  });

  it("does not charge a player twice for an already-owned weapon", () => {
    let state = stepSimulation(enabledDuel(), []);
    state = stepSimulation(state, [command(state, "attacker", "ghost")]);
    expect(state.players.attacker?.credits).toBe(300);
    state = stepSimulation(state, [command(state, "attacker", "ghost")]);
    expect(state.players.attacker?.credits).toBe(300);
    expect(state.events).toContainEqual(
      expect.objectContaining({
        type: "buyResult",
        accepted: false,
        reason: "already_owned",
      }),
    );
  });
});

describe("elimination round state machine", () => {
  it("plants the equipped attacker spike after a four-second hold inside a site", () => {
    const state = plantedDuel();

    expect(state.round.spike).toMatchObject({ status: "planted", siteId: "site-a" });
    expect(state.players.attacker).toMatchObject({ hasSpike: false, objectiveEquipped: false });
    expect(state.events).toContainEqual(expect.objectContaining({ type: "spikePlanted" }));
  });

  it("awards defenders the round after a seven-second defuse", () => {
    let state = plantedDuel();
    const position = state.round.spike.position!;
    state = {
      ...state,
      players: {
        ...state.players,
        defender: { ...state.players.defender!, position },
      },
    };
    for (let tick = 0; tick < 7 * 64; tick += 1) {
      state = stepSimulation(state, [{
        ...command(state, "defender", ""),
        buy: undefined,
        buttons: { fire: false, jump: false, crouch: false, walk: false, use: true },
      }]);
    }

    expect(state.round).toMatchObject({
      phase: "roundEnd",
      defenderScore: 1,
      roundWinner: "defenders",
      spike: { status: "defused" },
    });
    expect(state.events).toContainEqual(expect.objectContaining({ type: "spikeDefused" }));
  });

  it("resets or checkpoints defuse progress when the active defender changes", () => {
    let state = plantedDuel();
    const position = state.round.spike.position!;
    state = {
      ...state,
      players: {
        ...state.players,
        defender: { ...state.players.defender!, position },
        backup: createPlayerState("backup", "defenders", position),
      },
    };
    const defuse = (playerId: string) => [{
      ...command(state, playerId, ""),
      buy: undefined,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: true },
    }];
    for (let tick = 0; tick < 100; tick += 1) state = stepSimulation(state, defuse("defender"));
    state = stepSimulation(state, defuse("backup"));
    expect(state.round.spike).toMatchObject({ defuserId: "backup", progressTicks: 1 });

    for (let tick = 1; tick < state.roundConfig.spikeDefuseCheckpointTicks + 20; tick += 1) {
      state = stepSimulation(state, defuse("backup"));
    }
    state = stepSimulation(state, defuse("defender"));
    expect(state.round.spike.progressTicks).toBe(
      state.roundConfig.spikeDefuseCheckpointTicks + 1,
    );
  });

  it("keeps the round live after attacker elimination and awards detonation to attackers", () => {
    let state = plantedDuel();
    state = {
      ...state,
      players: {
        ...state.players,
        attacker: { ...state.players.attacker!, alive: false, health: 0 },
      },
    };
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("live");

    state = { ...state, tick: state.round.spike.detonateAtTick! };
    state = stepSimulation(state, []);
    expect(state.round).toMatchObject({
      phase: "roundEnd",
      attackerScore: 1,
      roundWinner: "attackers",
      spike: { status: "detonated" },
    });
    expect(state.events).toContainEqual(expect.objectContaining({ type: "spikeDetonated" }));
  });

  it("drops the spike on death and lets a nearby attacker pick it up", () => {
    let state = createSimulationState(["carrier", "teammate", "defender"]);
    state = {
      ...state,
      round: { ...state.round, enabled: true },
      players: {
        ...state.players,
        teammate: { ...state.players.teammate!, team: "attackers" },
      },
    };
    state = stepSimulation(state, []);
    state = { ...state, tick: state.round.phaseEndsAtTick };
    state = stepSimulation(state, []);
    const carrierPosition = state.players.carrier!.position;
    state = {
      ...state,
      players: {
        ...state.players,
        carrier: { ...state.players.carrier!, alive: false, health: 0 },
        teammate: { ...state.players.teammate!, position: carrierPosition },
      },
    };
    state = stepSimulation(state, []);

    expect(state.players.teammate?.hasSpike).toBe(true);
    expect(state.round.spike).toMatchObject({ status: "carried", carrierId: "teammate" });
    expect(state.events).toContainEqual(expect.objectContaining({
      type: "spikePickedUp",
      playerId: "teammate",
    }));
  });

  it("transitions warmup to buy to live and awards an elimination win", () => {
    let state = stepSimulation(enabledDuel(), []);
    expect(state.round.phase).toBe("buy");
    expect(state.round.roundNumber).toBe(1);
    expect(state.players.attacker?.loadout.secondary.weaponId).toBe("classic");
    expect(state.players.attacker?.loadout.primary).toBeUndefined();

    state = { ...state, tick: state.round.phaseEndsAtTick };
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("live");

    state = {
      ...state,
      players: {
        ...state.players,
        defender: { ...state.players.defender!, alive: false, health: 0 },
      },
    };
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("roundEnd");
    expect(state.round.attackerScore).toBe(1);
    expect(state.players.attacker?.credits).toBe(3_800);
    expect(state.players.defender?.credits).toBe(2_700);

    state = { ...state, tick: state.round.phaseEndsAtTick };
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("buy");
    expect(state.round.roundNumber).toBe(2);
    expect(state.round.attackerScore).toBe(1);
    expect(state.players.defender?.alive).toBe(true);
  });

  it("ends the match when a team reaches the configured win score", () => {
    let state = enabledDuel();
    state = {
      ...state,
      roundConfig: { ...state.roundConfig, roundsToWin: 1 },
      round: {
        ...state.round,
        phase: "roundEnd",
        roundNumber: 1,
        attackerScore: 1,
        phaseEndsAtTick: state.tick,
      },
    };
    state = stepSimulation(state, []);
    expect(state.round.phase).toBe("matchEnd");
    expect(state.round.matchWinner).toBe("attackers");
  });
});
