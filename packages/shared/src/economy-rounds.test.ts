import { describe, expect, it } from "vitest";
import { createSimulationState, stepSimulation, type InputCommand, type SimulationState } from "./index";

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

describe("economy", () => {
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
