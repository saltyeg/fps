# Networking model

The LAN implementation follows the same separation described by Valve's Source
multiplayer networking notes:

- The server owns a fixed 64 Hz world simulation and game rules.
- Clients send sampled input commands, never trusted hit results.
- The server sends 25 Hz delta snapshots against each client's last explicitly
  acknowledged baseline, plus authoritative input acknowledgement ticks.
- The local player predicts by running the same shared simulation, then rewinds
  to an authoritative snapshot and replays unacknowledged inputs.
- Remote players render from a 100 ms interpolation buffer.

Client snapshot reconstruction retains 64 immutable baselines. A delta is
applied against the exact `baseSnapshotId` named by the server, even when newer
full snapshots have arrived since that baseline was acknowledged. Missing
baselines are rejected safely; player removals are applied to the same retained
baseline before the reconstructed snapshot enters interpolation.

Reference: [Source Multiplayer Networking](https://developer.valvesoftware.com/wiki/Source_Multiplayer_Networking)

## LAN now, online later

WebSocket is only a `ClientTransport` and `ServerTransportHost` adapter;
the authoritative room and fixed-tick loop do not import `ws`. A later WebRTC
DataChannel or hosted WebSocket implementation therefore replaces the adapter
without changing `packages/shared` or the server simulation.

Prediction command ticks double as acknowledgement identifiers. The server runs
on its own clock: if a valid command arrives after its predicted tick, the room
coalesces all due commands, preserves fire/jump/use edges, executes the newest
movement/look state at the current authoritative tick, and acknowledges the
original client tick. This prevents ordinary network latency from silently
discarding input while keeping the zero-correction path for on-time LAN input.

## Lag-compensation seam

The authoritative room keeps one second of immutable player-state history and
can retrieve the frame at or immediately before a client-view tick. LAN hitscan
currently uses current server state. The future online adapter can validate a
reported view tick, obtain this historical frame, rewind other-player hitboxes
for the ray test, and restore current state—without changing transport-independent
movement, economy, or round rules. Static map collision is never rewound.

This deliberately preserves server authority. A client may report when it fired
and what it saw, but it never reports that a hit succeeded.

## LAN smoke coverage

`pnpm smoke:lan` connects two real WebSocket clients. It verifies map/protocol
handshake, authoritative input acknowledgement and movement, a remote-player
delta based on an older acknowledged snapshot, and disconnect propagation via
`removedPlayerIds`. It also drives a Sheriff purchase through the normal client
input protocol, moves both players into a clear lane through authoritative
noclip inputs, resolves the round with a server-confirmed hitscan elimination
seen by both clients, checks the attacker score increment, and advances into
round two without losing that score.
