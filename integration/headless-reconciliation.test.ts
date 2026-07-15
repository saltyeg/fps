import { describe, expect, it } from "vitest";
import { reconcilePrediction } from "../packages/client/src/net/prediction";
import { AuthoritativeRoom } from "../packages/server/src/room";
import type { InputCommand, SimulationState } from "../packages/shared/src/index";

describe("authoritative room and client prediction", () => {
  it("replays a scripted post-snapshot command stream with zero correction", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer("Headless client");
    room.state = {
      ...room.state,
      // This test isolates deterministic player mechanics from round ownership.
      round: { ...room.state.round, enabled: false },
    };

    let snapshot: SimulationState | undefined;
    const pendingInputs: InputCommand[] = [];
    for (let index = 0; index < 48; index += 1) {
      const command: InputCommand = {
        playerId,
        tick: room.state.tick,
        move: index < 20
          ? { x: 1, y: 0.25 }
          : index < 34
            ? { x: -1, y: 0 }
            : { x: 0, y: 0 },
        yaw: 0.2,
        pitch: -0.05,
        buttons: {
          fire: false,
          jump: index === 18,
          crouch: index >= 36,
          walk: index >= 42,
          use: false,
        },
      };
      expect(room.queueInput(playerId, command)).toBe(true);
      if (snapshot) pendingInputs.push(command);
      room.step();
      if (index === 15) snapshot = room.state;
    }

    expect(snapshot).toBeDefined();
    const reconciled = reconcilePrediction(snapshot!, playerId, pendingInputs, 0);
    expect(reconciled.tick).toBe(room.state.tick);
    expect(reconciled.players[playerId]).toEqual(room.state.players[playerId]);
  });
});
