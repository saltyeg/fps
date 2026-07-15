import { PROTOCOL_VERSION, parseServerMessage, type ClientMessage, type ServerMessage } from "@fps/net";
import {
  DEFAULT_COMBAT_CONFIG,
  DEFAULT_MOVEMENT_CONFIG,
  SIMULATION_HZ,
  type InputCommand,
} from "@fps/shared";
import WebSocket from "ws";

type MessageType = ServerMessage["type"];
let smokeStage = "initialization";

class SmokeClient {
  readonly socket: WebSocket;
  readonly #messages: ServerMessage[] = [];
  readonly #listeners = new Set<() => void>();
  #sequence = 0;

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.on("message", (data) => {
      this.#messages.push(parseServerMessage(data.toString()));
      for (const listener of this.#listeners) listener();
    });
  }

  async open(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.socket.once("open", resolve);
      this.socket.once("error", reject);
    });
  }

  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  sendInput(command: InputCommand, lastSnapshotId: number): void {
    this.send({
      type: "input",
      sequence: this.#sequence++,
      lastSnapshotId,
      command,
    });
  }

  next<T extends MessageType>(
    type: T,
    predicate: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    timeoutMilliseconds = 5_000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    return new Promise((resolve, reject) => {
      let timeout: ReturnType<typeof setTimeout>;
      const check = (): void => {
        const index = this.#messages.findIndex(
          (message) =>
            message.type === type &&
            predicate(message as Extract<ServerMessage, { type: T }>),
        );
        if (index < 0) return;
        const [message] = this.#messages.splice(index, 1);
        clearTimeout(timeout);
        this.#listeners.delete(check);
        resolve(message as Extract<ServerMessage, { type: T }>);
      };
      timeout = setTimeout(() => {
        this.#listeners.delete(check);
        reject(new Error(`Timed out waiting for ${type} during ${smokeStage}`));
      }, timeoutMilliseconds);
      this.#listeners.add(check);
      check();
    });
  }

  close(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise((resolve) => {
      this.socket.once("close", resolve);
      this.socket.close();
    });
  }
}

const url = process.env.FPS_SERVER_URL ?? "ws://127.0.0.1:8080";
const adminUrl = process.env.FPS_ADMIN_URL ?? "http://127.0.0.1:8081/command";
const admin = async (...args: string[]): Promise<void> => {
  const response = await fetch(adminUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ args }),
  });
  const result = await response.json() as { ok?: boolean; message?: string };
  if (!response.ok || !result.ok) {
    throw new Error(`Admin command ${args.join(" ")} failed: ${result.message ?? response.status}`);
  }
};
const clients = [new SmokeClient(url), new SmokeClient(url)];
try {
  smokeStage = "socket connection";
  await Promise.all(clients.map((client) => client.open()));
  for (const [index, client] of clients.entries()) {
    client.send({
      type: "join",
      protocolVersion: PROTOCOL_VERSION,
      playerName: `Smoke-${index + 1}`,
    });
  }
  smokeStage = "welcome";
  const welcomes = await Promise.all(clients.map((client) => client.next("welcome")));
  smokeStage = "initial snapshot";
  const baselines = await Promise.all(clients.map((client) => client.next("snapshot")));
  if (welcomes.some((welcome) => welcome.mapName !== "split")) {
    throw new Error("Server did not welcome both clients onto Split");
  }
  const firstPlayerId = welcomes[0]!.playerId;
  const secondPlayerId = welcomes[1]!.playerId;
  const baseline = baselines[0]!;
  const observerBaseline = baselines[1]!;
  const before = baseline.players[firstPlayerId]?.position;
  if (!before) throw new Error("Full baseline omitted the local player");
  clients[1]!.sendInput(
    {
      playerId: secondPlayerId,
      tick: observerBaseline.serverTick,
      move: { x: 0, y: 0 },
      yaw: 0,
      pitch: 0,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
    },
    observerBaseline.snapshotId,
  );
  await clients[1]!.next(
    "snapshot",
    (snapshot) => snapshot.acknowledgedInputTick >= observerBaseline.serverTick,
  );
  const lastTick = baseline.serverTick + 7;
  for (let tick = baseline.serverTick; tick <= lastTick; tick += 1) {
    clients[0]!.sendInput(
      {
        playerId: firstPlayerId,
        tick,
        move: { x: 1, y: 0 },
        yaw: 0,
        pitch: 0,
        buttons: {
          fire: false,
          jump: false,
          crouch: false,
          walk: false,
          use: false,
        },
      },
      baseline.snapshotId,
    );
  }
  smokeStage = "movement acknowledgement";
  const confirmed = await clients[0]!.next(
    "snapshot",
    (snapshot) => snapshot.acknowledgedInputTick >= lastTick,
  );
  const after = confirmed.players[firstPlayerId]?.position;
  if (!after) throw new Error("Authoritative movement delta omitted the local player");
  const displacement = Math.hypot(after.x - before.x, after.z - before.z);
  if (displacement <= 0) throw new Error("Authoritative player did not move");
  smokeStage = "observer movement delta";
  const observedMovement = await clients[1]!.next(
    "snapshot",
    (snapshot) =>
      !snapshot.full &&
      snapshot.baseSnapshotId === observerBaseline.snapshotId &&
      snapshot.players[firstPlayerId] !== undefined,
  );
  if (!observedMovement.players[firstPlayerId]) {
    throw new Error("Observer delta omitted the moving remote player");
  }

  // Exercise an authoritative economy/combat/round slice across both real
  // WebSocket clients. Admin only controls phase/time; purchases and shots
  // still travel through the normal client input protocol and shared sim.
  await admin("round", "reset");
  await admin("money", "on");
  smokeStage = "buy phase";
  const buyPhase = await clients[0]!.next(
    "snapshot",
    (snapshot) => snapshot.round.phase === "buy" && snapshot.round.roundNumber === 1,
  );
  clients[0]!.sendInput(
    {
      playerId: firstPlayerId,
      tick: buyPhase.serverTick,
      move: { x: 0, y: 0 },
      yaw: 0,
      pitch: 0,
      buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
      buy: { weaponId: "sheriff" },
    },
    buyPhase.snapshotId,
  );
  smokeStage = "purchase result";
  const buyEvents = await clients[0]!.next(
    "events",
    (message) => message.events.some(
      (event) => event.type === "buyResult"
        && event.playerId === firstPlayerId
        && event.weaponId === "sheriff"
        && event.accepted,
    ),
  );
  const buyResult = buyEvents.events.find(
    (event) => event.type === "buyResult" && event.playerId === firstPlayerId,
  );
  if (buyResult?.type !== "buyResult" || !buyResult.accepted) {
    throw new Error("Server did not authorize the Sheriff purchase");
  }

  await admin("round", "start");
  smokeStage = "live phase";
  const liveSnapshots = await Promise.all(clients.map((client) => client.next(
    "snapshot",
    (snapshot) => snapshot.round.phase === "live",
  )));

  // Move both players through the normal authoritative noclip input path to a
  // clear lane above the map. Inputs stay inside the server's future-tick
  // acceptance window, so this remains valid even when finalized team spawns
  // are on opposite ends of a full-size map.
  type FlightControl = Readonly<{ moveX: number; moveY: number; yaw: number; vertical: number }>;
  const flyBatch = async (
    baselines: readonly typeof liveSnapshots[number][],
    ticks: number,
    controls: readonly FlightControl[],
    toggleNoclip = false,
  ): Promise<typeof liveSnapshots> => {
    const finalTicks: number[] = [];
    for (const [index, client] of clients.entries()) {
      const baseline = baselines[index]!;
      const playerId = welcomes[index]!.playerId;
      const control = controls[index]!;
      for (let offset = 0; offset < ticks; offset += 1) {
        client.sendInput(
          {
            playerId,
            tick: baseline.serverTick + offset,
            move: { x: control.moveX, y: control.moveY },
            yaw: control.yaw,
            pitch: 0,
            buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
            verticalMove: control.vertical,
            ...(toggleNoclip && offset === 0 ? { noclipToggle: true } : {}),
          },
          baseline.snapshotId,
        );
      }
      finalTicks.push(baseline.serverTick + ticks - 1);
    }
    return Promise.all(clients.map((client, index) => client.next(
      "snapshot",
      (snapshot) => snapshot.acknowledgedInputTick >= finalTicks[index]!,
    )));
  };

  smokeStage = "noclip vertical clearance";
  let flightSnapshots = await flyBatch(
    liveSnapshots,
    80,
    clients.map(() => ({ moveX: 0, moveY: 0, yaw: 0, vertical: 1 })),
    true,
  );
  const elevatedShooter = flightSnapshots[0]!.players[firstPlayerId];
  const elevatedTarget = flightSnapshots[0]!.players[secondPlayerId];
  if (!elevatedShooter || !elevatedTarget) {
    throw new Error("Vertical-clearance snapshot omitted a player");
  }
  const initialDeltaX = elevatedTarget.position.x - elevatedShooter.position.x;
  const initialDeltaZ = elevatedTarget.position.z - elevatedShooter.position.z;
  const initialDistance = Math.hypot(initialDeltaX, initialDeltaZ);
  const desiredDistance = 20;
  const noclipSpeed = DEFAULT_MOVEMENT_CONFIG.runSpeedMetersPerSecond * 2;
  let approachTicks = Math.max(
    0,
    Math.floor(
      ((initialDistance - desiredDistance) / 2 / noclipSpeed) * SIMULATION_HZ,
    ),
  );
  const shooterApproachYaw = Math.atan2(initialDeltaX, initialDeltaZ);
  const targetApproachYaw = shooterApproachYaw + Math.PI;
  smokeStage = "noclip firing lane";
  while (approachTicks > 0) {
    const batchTicks = Math.min(96, approachTicks);
    flightSnapshots = await flyBatch(flightSnapshots, batchTicks, [
      { moveX: 0, moveY: 1, yaw: shooterApproachYaw, vertical: 0 },
      { moveX: 0, moveY: 1, yaw: targetApproachYaw, vertical: 0 },
    ]);
    approachTicks -= batchTicks;
  }
  const shooter = flightSnapshots[0]!.players[firstPlayerId];
  const target = flightSnapshots[0]!.players[secondPlayerId];
  if (!shooter || !target) throw new Error("Elevated firing-lane snapshot omitted a player");
  const deltaX = target.position.x - shooter.position.x;
  const deltaZ = target.position.z - shooter.position.z;
  const horizontalDistance = Math.hypot(deltaX, deltaZ);
  if (horizontalDistance <= 2 || horizontalDistance >= 30) {
    throw new Error(`Smoke firing lane has invalid distance ${horizontalDistance}`);
  }
  const targetHeadY =
    target.position.y + target.capsuleHeight - DEFAULT_COMBAT_CONFIG.headCenterOffsetMeters;
  const shooterEyeY = shooter.position.y + DEFAULT_MOVEMENT_CONFIG.standingEyeHeightMeters;
  const aimYaw = Math.atan2(deltaX, deltaZ);
  const aimPitch = -Math.atan2(targetHeadY - shooterEyeY, horizontalDistance);
  const fireTick = flightSnapshots[0]!.serverTick;
  clients[0]!.sendInput(
    {
      playerId: firstPlayerId,
      tick: fireTick,
      move: { x: 0, y: 0 },
      yaw: aimYaw,
      pitch: aimPitch,
      buttons: { fire: true, jump: false, crouch: false, walk: false, use: false },
      equip: "secondary",
    },
    flightSnapshots[0]!.snapshotId,
  );
  smokeStage = "authoritative elimination";
  const combatEvents = await Promise.all(clients.map((client) => client.next(
    "events",
    (message) => message.events.some(
      (event) => event.type === "shot"
        && event.shooterId === firstPlayerId
        && event.weaponId === "sheriff",
    ),
  )));
  const eliminationSeenByAll = combatEvents.every((message) => message.events.some(
    (event) => event.type === "kill"
      && event.killerId === firstPlayerId
      && event.victimId === secondPlayerId,
  ));
  if (!eliminationSeenByAll) {
    throw new Error(`Authoritative Sheriff shot did not eliminate target: ${JSON.stringify({
      shooter: shooter.position,
      target: target.position,
      aimYaw,
      aimPitch,
      events: combatEvents.map((message) => message.events),
    })}`);
  }
  smokeStage = "elimination score";
  const scoredRound = await clients[0]!.next(
    "snapshot",
    (snapshot) => snapshot.round.phase === "roundEnd" && snapshot.round.attackerScore === 1,
  );
  await admin("round", "next");
  smokeStage = "next round";
  const nextRound = await clients[0]!.next(
    "snapshot",
    (snapshot) => snapshot.round.phase === "buy"
      && snapshot.round.roundNumber === 2
      && snapshot.round.attackerScore === 1,
  );
  await admin("money", "off");

  await clients[0]!.close();
  smokeStage = "disconnect propagation";
  const observedDisconnect = await clients[1]!.next(
    "snapshot",
    (snapshot) =>
      !snapshot.full &&
      snapshot.removedPlayerIds.includes(firstPlayerId),
  );
  process.stdout.write(
    `${JSON.stringify({
      map: welcomes[0]!.mapName,
      playerIds: welcomes.map((welcome) => welcome.playerId),
      simulationHz: welcomes[0]!.simulationHz,
      acknowledgedInputTick: confirmed.acknowledgedInputTick,
      authoritativeDisplacementMeters: displacement,
      observerDeltaBaseSnapshotId: observedMovement.baseSnapshotId,
      authoritativePurchase: buyResult.weaponId,
      eliminationBroadcastClients: combatEvents.length,
      firingLaneMeters: horizontalDistance,
      attackerScore: scoredRound.round.attackerScore,
      nextRound: nextRound.round.roundNumber,
      disconnectedPlayerId: observedDisconnect.removedPlayerIds[0],
    })}\n`,
  );
} finally {
  await admin("money", "off").catch(() => undefined);
  await Promise.all(clients.map((client) => client.close()));
}
