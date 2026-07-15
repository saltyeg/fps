import { describe, expect, it } from "vitest";
import { applyDebugPlayerAction, applyDebugRoundAction } from "./debug";
import { createSimulationState } from "./factories";

describe("shared deterministic debug transitions", () => {
  it("targets player recovery and resource actions", () => {
    let state = createSimulationState(["a", "b"]);
    let result = applyDebugPlayerAction(state, "a", { type: "kill" });
    expect(result.changed).toBe(1);
    expect(result.state.players.a).toMatchObject({ alive: false, health: 0 });
    expect(result.state.players.b?.alive).toBe(true);

    state = result.state;
    result = applyDebugPlayerAction(state, "a", { type: "respawn" });
    expect(result.state.players.a).toMatchObject({ alive: true, health: 100 });

    result = applyDebugPlayerAction(result.state, "all", { type: "credits", amount: 99_999 });
    expect(Object.values(result.state.players).every((player) => player.credits === 9_000)).toBe(true);
  });

  it("owns round debug transitions in shared", () => {
    const initial = createSimulationState(["a", "b"]);
    const live = applyDebugRoundAction(initial, "start");
    expect(live.round).toMatchObject({ enabled: true, phase: "live", roundNumber: 1 });
    const reset = applyDebugRoundAction(live, "reset");
    expect(reset.round).toMatchObject({ phase: "buy", roundNumber: 1, attackerScore: 0 });
  });
});
