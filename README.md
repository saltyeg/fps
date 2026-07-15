# LAN Tactical FPS

Babylon.js + Havok browser FPS prototype with a pure TypeScript shared simulation,
authoritative Node/WebSocket server, client prediction/reconciliation, deterministic
weapons, economy, and spike plant/defuse rounds.

The M5 prototype includes primary/secondary/knife/spike equipment slots,
authoritative purchases,
round announcements, a camera-space weapon viewmodel with recoil/muzzle feedback,
lightmapped Split geometry, a procedural daylight skybox with near-overhead sun,
an actual-map radar showing teammates/objectives/ascenders without leaking enemy
positions, and a built-in map authoring mode. The current material treatment is a
high-resolution prototype pass, not final production art.

## Run

Requires Node 22+ and pnpm.

```sh
pnpm install
pnpm dev
```

- Networked Split map: <http://localhost:5173/>
- Offline Split movement/gunplay lab: <http://localhost:5173/?offline=1>
- Split spawn/site/rope editor: <http://localhost:5173/?edit=1>
- Join a LAN host: `http://HOST_IP:5173/?server=ws://HOST_IP:8080`

Click the canvas for pointer lock. Use WASD, Space, Ctrl, Shift, mouse/fire,
1 for primary, 2 for secondary, 3 for knife, 4 for the attacker spike, and B for
the buy menu. Hold E to plant or defuse the spike and to use an authored rope. For
map and combat testing, N toggles authoritative noclip; use WASD to fly, Space
to rise, Ctrl to descend, and Shift for precision movement. Noclip suppresses
the normal airborne accuracy penalty so elevated combat tests remain repeatable.

## Place spawns, polygonal bomb sites, and ropes

Open <http://localhost:5173/?edit=1>, walk to the desired location, and use the
right-side authoring panel. Attacker/defender spawn arrows capture both the
player's feet position and facing direction. Buying is allowed globally during
the buy phase, matching Valorant; there are no buy-zone volumes. To author a
bomb site, walk its plantable boundary and press **3** at every turn, then press
**Enter** or **Finish site** after at least three corners. The editor supports
concave and irregular outlines, exact X/Z and height-range fields, and draggable
corner dots. Field edits update live without stealing keyboard focus.
To author a rope, stand at its bottom and press **4** (or **+ rope bottom**),
toggle noclip with **N**, fly to its top, and click **Set top here** on the rope
card. Adjust its radius if needed. Rope volumes are semantic metadata rather than
something the print STL can identify reliably, so the current Split map requires
these placements before its ascenders become climbable.
Press **Save map** (or Ctrl/Cmd+K) to update both:

- `maps/split/authoring.json` — durable hand-authored source data.
- `maps/split/meta.json` — runtime metadata loaded by the client/server.

The editor also downloads JSON as a fallback outside the Vite development
server. `authoring.json` is automatically preserved and merged when the CAD/STL
pipeline is rebuilt, so geometry regeneration does not erase placements. Restart
the game server and refresh play clients after saving so they reload the map metadata.

## Admin debug controls

With `pnpm dev` running, a loopback-only control server accepts authoritative
debug commands from a second terminal:

```sh
pnpm admin -- status
pnpm admin -- round start
pnpm admin -- round next
pnpm admin -- round reset
pnpm admin -- money on
pnpm admin -- money off
pnpm admin -- credits max
pnpm admin -- credits 800 player-1
pnpm admin -- heal
pnpm admin -- kill player-2
pnpm admin -- respawn player-2
pnpm admin -- ammo
```

Omit the player id (or use `all`) to affect everyone. The admin HTTP listener is
bound to `127.0.0.1:8081`, so LAN clients cannot invoke it.

## Packages

- `packages/shared`: deterministic 64 Hz movement, rope traversal, combat,
  weapons, economy, spike objective, and round state. It has no Babylon or DOM
  imports; weapon definitions live in
  `data/weapons.json` and movement/combat/economy/round tuning in `data/rules.json`.
- `packages/net`: validated wire schemas and transport interface.
- `packages/client`: Babylon/Havok rendering, input, prediction, interpolation,
  HUD, and buy UI.
- `packages/server`: authoritative 64 Hz room and 25 Hz delta snapshots.
- `tools/asset-pipeline`: STEP/3MF/STL import, GLB collision/visual output,
  deterministic collision heightfield, Recast navmesh, and Blender/KTX2
  lightmap authoring.

## Split map

The unitless print STL is converted at 0.825 meters/model-unit and baked into
`maps/split`. The measurement and its uncertainty are recorded in
[`docs/split-scale-calibration.md`](docs/split-scale-calibration.md). Rebuild it with:

```sh
pnpm build:map -- --name split --input "files/MAPA SPLIT V2.stl" \
  --scale 0.825 --translate "-103.125,-5.775,77.5" \
  --scale-note "2.0-unit cover calibrated to 1.65 m; footprint cross-check ~120 m"
```

Then run `pnpm preview:map -- --map-dir maps/split` and review the material pass
in-engine. Pause for approval before running `pnpm author:map -- --map-dir
maps/split --resolution 4096 --samples 1024` to weld the print mesh, generate
UV2, bake the current 4096px/1024-sample Cycles lightmap, and encode it as UASTC
KTX2. A production material pass can replace it later without changing map
collision or authoring data.

## Verify

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm smoke:lan # with pnpm dev running in another terminal
```

The LAN smoke uses two actual WebSocket clients and exercises authoritative
movement, a Sheriff purchase, server-confirmed elimination, score advancement,
the following buy phase, delta snapshots, and disconnect propagation. Unit and
room integration tests additionally cover authoritative planting, interrupted
and completed defuses, detonation, equipment ownership, and rope traversal.

Physics provenance and tuning values are in
[`docs/physics-tuning.md`](docs/physics-tuning.md).
The command/snapshot, interpolation, and future rewind model is documented in
[`docs/networking.md`](docs/networking.md).
