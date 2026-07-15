import { describe, expect, it } from "vitest";
import { AdminController } from "./admin";
import { AuthoritativeRoom } from "./room";

describe("authoritative admin controls", () => {
  it("starts, advances, and resets rounds", () => {
    const room = new AuthoritativeRoom();
    room.addPlayer();
    const admin = new AdminController(room);
    expect(admin.execute(["round", "start"]).ok).toBe(true);
    expect(room.state.round.phase).toBe("live");
    expect(admin.execute(["round", "next"]).ok).toBe(true);
    expect(room.state.round.phaseEndsAtTick).toBe(room.state.tick);
    expect(admin.execute(["round", "reset"]).ok).toBe(true);
    expect(room.state.round).toMatchObject({ phase: "buy", roundNumber: 1, attackerScore: 0 });
  });

  it("maintains infinite money and supports targeted recovery controls", () => {
    const room = new AuthoritativeRoom();
    const first = room.addPlayer();
    const second = room.addPlayer();
    const admin = new AdminController(room);
    expect(admin.execute(["money", "on"]).ok).toBe(true);
    expect(room.state.players[first]?.credits).toBe(room.state.economyConfig.maximumCredits);
    room.state = {
      ...room.state,
      players: {
        ...room.state.players,
        [first]: { ...room.state.players[first]!, credits: 0, health: 1 },
      },
    };
    admin.maintain();
    expect(room.state.players[first]?.credits).toBe(room.state.economyConfig.maximumCredits);
    expect(admin.execute(["heal", first]).ok).toBe(true);
    expect(room.state.players[first]?.health).toBe(100);
    expect(room.state.players[second]?.health).toBe(100);
    expect(admin.execute(["credits", "500", second]).ok).toBe(true);
    expect(room.state.players[second]?.credits).toBe(500);
  });

  it("can eliminate a targeted player to test the authoritative round loop", () => {
    const room = new AuthoritativeRoom();
    const attacker = room.addPlayer();
    const defender = room.addPlayer();
    const admin = new AdminController(room);
    expect(admin.execute(["round", "start"]).ok).toBe(true);
    expect(admin.execute(["kill", defender]).ok).toBe(true);
    expect(room.state.players[attacker]?.alive).toBe(true);
    expect(room.state.players[defender]?.alive).toBe(false);
    room.step();
    expect(room.state.round).toMatchObject({ phase: "roundEnd", attackerScore: 1 });
  });
});
