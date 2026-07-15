import { describe, expect, it } from "vitest";
import { AuthoritativeRoom } from "./room";

describe("authoritative room snapshots", () => {
  it("applies authored spawn position and facing direction", () => {
    const room = new AuthoritativeRoom({
      spawns: {
        attackers: [{ position: { x: 2, y: 0, z: 3 }, yaw: 0.75 }],
        defenders: [{ position: { x: -2, y: 0, z: -3 }, yaw: -0.75 }],
      },
    });
    const attacker = room.addPlayer();
    const defender = room.addPlayer();
    expect(room.state.players[attacker]).toMatchObject({
      position: { x: 2, y: 0, z: 3 },
      yaw: 0.75,
    });
    expect(room.state.players[defender]).toMatchObject({
      position: { x: -2, y: 0, z: -3 },
      yaw: -0.75,
    });
  });

  it("sends a full baseline followed by player deltas", () => {
    const room = new AuthoritativeRoom();
    const firstPlayer = room.addPlayer();
    room.addPlayer();
    room.step();
    const full = room.snapshotFor(firstPlayer);
    expect(room.acknowledgeSnapshot(firstPlayer, full.snapshotId)).toBe(true);
    const unchanged = room.snapshotFor(firstPlayer);
    expect(full.full).toBe(true);
    expect(Object.keys(full.players)).toHaveLength(2);
    expect(unchanged.full).toBe(false);
    expect(unchanged.baseSnapshotId).toBe(full.snapshotId);
    expect(unchanged.players).toEqual({});

    room.queueInput(firstPlayer, {
      playerId: firstPlayer,
      tick: room.state.tick,
      move: { x: 1, y: 0 },
      yaw: 0,
      pitch: 0,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
    });
    room.step();
    const changed = room.snapshotFor(firstPlayer);
    expect(changed.players[firstPlayer]?.position.x).toBeLessThan(
      full.players[firstPlayer]?.position.x ?? 0,
    );
  });

  it("deltas only from a baseline the client has acknowledged", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    const first = room.snapshotFor(playerId);
    const beforeAck = room.snapshotFor(playerId);
    expect(first.full).toBe(true);
    expect(beforeAck.full).toBe(true);
    expect(room.acknowledgeSnapshot(playerId, first.snapshotId)).toBe(true);
    const afterAck = room.snapshotFor(playerId);
    expect(afterAck.full).toBe(false);
    expect(afterAck.baseSnapshotId).toBe(first.snapshotId);
    expect(room.acknowledgeSnapshot(playerId, 999_999)).toBe(false);
  });

  it("rejects spoofed player identifiers", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    expect(
      room.queueInput(playerId, {
        playerId: "someone-else",
        tick: 0,
        move: { x: 0, y: 0 },
        yaw: 0,
        pitch: 0,
        buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
      }),
    ).toBe(false);
  });

  it("executes and acknowledges a late prediction command at the current server tick", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    for (let index = 0; index < 5; index += 1) room.step();
    const issuedTick = room.state.tick - 3;
    const before = room.state.players[playerId]!.position.x;
    expect(
      room.queueInput(playerId, {
        playerId,
        tick: issuedTick,
        move: { x: 1, y: 0 },
        yaw: 0,
        pitch: 0,
        buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
      }),
    ).toBe(true);
    room.step();
    expect(room.state.players[playerId]!.position.x).toBeLessThan(before);
    expect(room.snapshotFor(playerId).acknowledgedInputTick).toBe(issuedTick);
  });

  it("preserves a noclip toggle when late input frames are coalesced", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    for (let index = 0; index < 3; index += 1) room.step();
    const input = (tick: number, noclipToggle = false) => ({
      playerId,
      tick,
      move: { x: 0, y: 0 },
      yaw: 0,
      pitch: 0,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
      ...(noclipToggle ? { noclipToggle: true } : {}),
    });
    expect(room.queueInput(playerId, input(room.state.tick - 1, true))).toBe(true);
    expect(room.queueInput(playerId, input(room.state.tick))).toBe(true);
    room.step();
    expect(room.state.players[playerId]?.noclip).toBe(true);
  });

  it("emits every authoritative automatic-weapon shot while fire is held", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    room.state = { ...room.state, round: { ...room.state.round, enabled: false } };
    let emittedShots = 0;
    const startingAmmo = room.state.players[playerId]!.loadout.primary!.magazineAmmo;
    for (let index = 0; index < 64; index += 1) {
      room.queueInput(playerId, {
        playerId,
        tick: room.state.tick,
        move: { x: 0, y: 0 },
        yaw: 0,
        pitch: 0,
        buttons: { fire: true, jump: false, crouch: false, walk: false, use: false },
      });
      emittedShots += room.step().filter(
        (event) => event.type === "shot" && event.shooterId === playerId,
      ).length;
    }
    const endingAmmo = room.state.players[playerId]!.loadout.primary!.magazineAmmo;
    expect(emittedShots).toBeGreaterThanOrEqual(9);
    expect(emittedShots).toBe(startingAmmo - endingAmmo);
  });

  it("retains one second of authoritative player history for the rewind seam", () => {
    const room = new AuthoritativeRoom();
    const playerId = room.addPlayer();
    room.step();
    const historicalTick = room.state.tick;
    const historicalX = room.state.players[playerId]!.position.x;
    room.queueInput(playerId, {
      playerId,
      tick: room.state.tick,
      move: { x: 1, y: 0 },
      yaw: 0,
      pitch: 0,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
    });
    room.step();
    expect(room.state.players[playerId]!.position.x).toBeLessThan(historicalX);
    expect(room.playerStateAtOrBefore(historicalTick)?.players[playerId]?.position.x).toBe(
      historicalX,
    );
    expect(room.playerStateAtOrBefore(room.state.tick + 1)).toBeUndefined();
  });

  it("authoritatively advances a complete elimination round into the next buy", () => {
    const room = new AuthoritativeRoom();
    const attacker = room.addPlayer();
    const defender = room.addPlayer();
    room.step();
    expect(room.state.round.phase).toBe("buy");

    room.state = { ...room.state, tick: room.state.round.phaseEndsAtTick };
    room.step();
    expect(room.state.round.phase).toBe("live");
    room.state = {
      ...room.state,
      players: {
        ...room.state.players,
        [defender]: { ...room.state.players[defender]!, health: 0, alive: false },
      },
    };
    room.step();
    expect(room.state.round).toMatchObject({ phase: "roundEnd", attackerScore: 1 });

    room.state = { ...room.state, tick: room.state.round.phaseEndsAtTick };
    room.step();
    expect(room.state.round).toMatchObject({ phase: "buy", roundNumber: 2, attackerScore: 1 });
    expect(room.snapshotFor(attacker).round.attackerScore).toBe(1);
  });

  it("authoritatively plants and defuses the spike from network input frames", () => {
    const room = new AuthoritativeRoom();
    const attacker = room.addPlayer();
    const defender = room.addPlayer();
    room.step();
    room.state = { ...room.state, tick: room.state.round.phaseEndsAtTick };
    room.step();
    room.state = {
      ...room.state,
      players: {
        ...room.state.players,
        [attacker]: { ...room.state.players[attacker]!, position: { x: 0, y: 0, z: 0 } },
      },
    };
    const queueUse = (playerId: string, use: boolean, equip?: "spike") => {
      room.queueInput(playerId, {
        playerId,
        tick: room.state.tick,
        move: { x: 0, y: 0 },
        yaw: 0,
        pitch: 0,
        buttons: { fire: false, jump: false, crouch: false, walk: false, use },
        ...(equip ? { equip } : {}),
      });
      return room.step();
    };
    queueUse(attacker, false, "spike");
    for (let index = 0; index < room.state.roundConfig.spikePlantTicks; index += 1) {
      queueUse(attacker, true);
    }
    expect(room.state.round.spike.status).toBe("planted");

    room.state = {
      ...room.state,
      players: {
        ...room.state.players,
        [defender]: {
          ...room.state.players[defender]!,
          position: room.state.round.spike.position!,
        },
      },
    };
    for (let index = 0; index < room.state.roundConfig.spikeDefuseTicks; index += 1) {
      queueUse(defender, true);
    }
    expect(room.state.round).toMatchObject({ phase: "roundEnd", defenderScore: 1 });
    expect(room.snapshotFor(defender).round.spike.status).toBe("defused");
  });

  it("drops a carried spike when its attacker disconnects", () => {
    const room = new AuthoritativeRoom();
    const carrier = room.addPlayer();
    room.addPlayer();
    const teammate = room.addPlayer();
    room.step();
    const dropPosition = room.state.players[carrier]!.position;

    room.removePlayer(carrier);

    expect(room.state.players[teammate]).toBeDefined();
    expect(room.state.round.spike).toMatchObject({
      status: "dropped",
      position: dropPosition,
    });
  });
});
