import { PROTOCOL_VERSION, type ServerMessage, type ServerTransportPeer } from "@fps/net";
import { SIMULATION_HZ } from "@fps/shared";
import { loadRuntimeMap } from "./map";
import { AdminController } from "./admin";
import { startAdminServer } from "./admin-server";
import { WebSocketServerHost } from "./net/websocket-host";
import { AuthoritativeRoom, SNAPSHOT_HZ } from "./room";

const port = Number(process.env.PORT ?? 8080);
const bindHost = process.env.HOST ?? "0.0.0.0";
const runtimeMap = await loadRuntimeMap();
if (runtimeMap.fallbackSpawnTeams.length > 0) {
  process.stderr.write(
    `Map ${runtimeMap.name} has no authored ${runtimeMap.fallbackSpawnTeams.join(" or ")} spawn; using a temporary runtime fallback\n`,
  );
}
const room = new AuthoritativeRoom({ world: runtimeMap.world, spawns: runtimeMap.spawns });
const admin = new AdminController(room);
const transport = new WebSocketServerHost({ host: bindHost, port });
const adminPort = Number(process.env.ADMIN_PORT ?? 8081);
const adminServer = await startAdminServer(admin, adminPort);
const playerByPeer = new Map<ServerTransportPeer, string>();
const lastSequenceByPeer = new Map<ServerTransportPeer, number>();
let snapshotAccumulator = 0;

const send = (peer: ServerTransportPeer, message: ServerMessage): void => peer.send(message);

transport.onConnection((peer) => {
  peer.onMessage((message) => {
    try {
      if (message.type === "join") {
        if (playerByPeer.has(peer)) return;
        const playerId = room.addPlayer(message.playerName);
        playerByPeer.set(peer, playerId);
        lastSequenceByPeer.set(peer, -1);
        send(peer, {
          type: "welcome",
          protocolVersion: PROTOCOL_VERSION,
          playerId,
          serverTick: room.state.tick,
          simulationHz: SIMULATION_HZ,
          snapshotHz: SNAPSHOT_HZ,
          mapName: runtimeMap.name,
        });
        send(peer, room.snapshotFor(playerId));
        return;
      }
      const playerId = playerByPeer.get(peer);
      if (!playerId) {
        send(peer, { type: "error", code: "join_required", message: "Join before input" });
        return;
      }
      const lastSequence = lastSequenceByPeer.get(peer) ?? -1;
      if (message.sequence <= lastSequence) return;
      lastSequenceByPeer.set(peer, message.sequence);
      room.acknowledgeSnapshot(playerId, message.lastSnapshotId);
      room.queueInput(playerId, message.command);
    } catch (error) {
      send(peer, {
        type: "error",
        code: "invalid_message",
        message: error instanceof Error ? error.message : "Invalid message",
      });
    }
  });
  peer.onClose(() => {
    const playerId = playerByPeer.get(peer);
    if (playerId) room.removePlayer(playerId);
    playerByPeer.delete(peer);
    lastSequenceByPeer.delete(peer);
  });
});

const step = (): void => {
  const events = room.step();
  admin.maintain();
  if (events.length > 0) {
    for (const peer of playerByPeer.keys()) {
      send(peer, { type: "events", serverTick: room.state.tick, events: [...events] });
    }
  }
  snapshotAccumulator += SNAPSHOT_HZ;
  if (snapshotAccumulator >= SIMULATION_HZ) {
    snapshotAccumulator -= SIMULATION_HZ;
    for (const [peer, playerId] of playerByPeer) send(peer, room.snapshotFor(playerId));
  }
};

const tickMilliseconds = 1000 / SIMULATION_HZ;
let nextTick = performance.now() + tickMilliseconds;
const pump = (): void => {
  const now = performance.now();
  let catchupSteps = 0;
  while (now >= nextTick && catchupSteps < 8) {
    step();
    nextTick += tickMilliseconds;
    catchupSteps += 1;
  }
  setTimeout(pump, Math.max(0, nextTick - performance.now()));
};
pump();

process.stdout.write(
  `Authoritative FPS server listening on ws://${bindHost}:${port} at ${SIMULATION_HZ} Hz · map ${runtimeMap.name}\nAdmin CLI listening on http://127.0.0.1:${adminPort}\n`,
);

const shutdown = (): void => {
  adminServer.close();
  void transport.close().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
