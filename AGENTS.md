# Tactical FPS engineering conventions

## Architecture boundaries

- `packages/shared` is the only home for gameplay rules. It must remain pure TypeScript and must never import Babylon.js, browser DOM APIs, WebSocket libraries, or server APIs.
- Both client prediction and server authority execute the same exported simulation step from `packages/shared`.
- `packages/client` renders shared state, collects inputs, predicts the local player, and reconciles authoritative state. It must not invent game rules.
- `packages/server` schedules the authoritative fixed-timestep loop and validates client requests. It must not duplicate shared rules.
- `packages/net` owns transport interfaces and wire schemas. Shared game state must not depend on a transport.

## Simulation rules

- The initial simulation rate is 64 Hz and is defined once in `packages/shared`.
- Simulation steps must not read wall-clock time or call `Date.now()` or `Math.random()`.
- Random gameplay outcomes use explicit deterministic seeds stored in simulation state.
- Movement, weapons, economy, and round tuning values are data, not literals scattered through code.
- Coordinates and authored map dimensions use meters. Babylon world units are meters.
- The map pipeline, metadata, deterministic collision, and Babylon scene all use
  right-handed Y-up coordinates. Do not let the glTF loader insert a handedness mirror.

## Delivery order

- Build and verify milestones M0 through M5 in order.
- Keep every completed milestone runnable before starting the next.
- Do not scaffold later gameplay systems in advance of the current milestone.
- Prefer headless unit tests for shared rules and real-browser verification for rendering, controls, and multiplayer behavior.

## Asset pipeline

- Source CAD is immutable input. Generated artifacts live under `maps/<name>/`.
- Every map build emits explicit unit/scale metadata and validates it against the player capsule.
- Visual and collision geometry are separate outputs; collision geometry must remain invisible on the client.
- Every production map also emits `collision.bin`; client prediction and server
  authority must load the same deterministic collision artifact.
- `maps/<name>/authoring.json` is the durable source for manually placed spawn
  points and polygonal bomb-site footprints. Mesh rebuilds must preserve it and
  merge it into runtime `meta.json`.
