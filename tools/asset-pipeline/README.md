# CAD map asset pipeline

The CLI turns a STEP B-rep, 3MF mesh, or STL mesh into runtime map artifacts:
`visual.glb`, `collision.glb`, deterministic `collision.bin`, `nav.bin`, and
`meta.json` provenance/scale/runtime metadata. Manual spawn points, polygonal
bomb-site footprints, and climbable rope volumes live in the adjacent
`authoring.json` file.

```sh
pnpm build:map -- --name practice --input ./source/practice.step
pnpm build:map -- --name practice --input ./source/practice.3mf
pnpm build:map -- --name practice --input ./source/practice.stl --scale 0.75 \
  --scale-note "2.0-unit crates calibrated to 1.5 m" --translate "-10,-2,5"
```

STEP tessellation uses OpenCascade through `occt-import-js` and explicitly requests
meter output. 3MF uses its declared unit. STL has no unit metadata, so its
`--scale` value is interpreted as meters per model unit. All formats are converted from CAD Z-up
to the runtime's right-handed Y-up coordinates. `--scale` is available only for a
known source-export mismatch and is recorded in metadata.
`--translate` is applied after conversion and is also recorded; use it to anchor
a measured source floor/spawn without adding runtime-only transforms.

This M1 stage intentionally keeps the visual and Havok collision triangle topology
equal. It rasterizes walkable surfaces into `collision.bin`; both shared client
prediction and server authority use that same portable heightfield for capsule and
hitscan collision. It also generates `nav.bin` through Recast with agent settings
derived from the 0.4 m radius / 1.8 m player capsule.

M1 has an explicit art-approval gate. First generate and inspect the material
preview in-engine; this detaches any previous lightmap so lighting is not baked
into the review:

```sh
pnpm preview:map -- --map-dir maps/practice
```

Pause for visual approval here. Only after approval, run the final authoring
stage on a workstation with Blender and Khronos `toktx` installed to create UV2,
bake a Cycles lightmap, and encode `lightmap.ktx2`:

```sh
pnpm author:map -- --map-dir maps/practice --resolution 4096 --samples 1024
```

The authoring CLI discovers Blender in `/Applications/Blender.app` and Khronos
KTX-Software 4.4.2 in `~/.local/share/ktx-4.4.2`; `BLENDER_PATH` and
`TOKTX_PATH` override those locations. The current Split artifacts were validated
with the official Khronos `ktx validate --gltf-basisu` command.
The high-quality preset uses a 4096² atlas, 1024 Cycles samples, protected UV
island margins, and UASTC quality-3 plus lossless Zstandard supercompression.

LLM-authored decoration has its own earlier approval gate. The durable
`decoration-plan.json` catalogs original mural, signage, and weathering assets;
it must remain at `asset-review` with no placements until a human approves every
asset. Validate the catalog and open its adjacent `decoration/review.html` board:

```sh
pnpm review:decoration -- --map-dir maps/split
open maps/split/decoration/review.html
```

Only after that approval does the pipeline advance to wall-patch analysis and
placement review. Decoration never changes collision or navmesh artifacts, and
the production GLB/lightmap bake remains a separate final approval step.

Once the style assets are approved, create the geometry-backed placement review:

```sh
pnpm plan:decoration -- --map-dir maps/split
open maps/split/decoration/placement-review.html
```

After approved assets have been mapped to selected wall candidates, emit the
compact client artifact without rebuilding geometry, collision, navigation, or
the lightmap:

```sh
pnpm build:decoration-runtime -- --map-dir maps/split
```

The generated `decoration-runtime.json` contains only validated render-plane
transforms and map-relative asset paths; the large analysis files remain
offline authoring inputs.

The planner reads stable `collision.glb`, welds the disconnected STL triangle
soup, preserves doorway/concavity occupancy, and rejects wall faces that do not
border spawn-reachable `collision.bin` floor cells. Its candidate plan uses
`nav.bin` routes for area context and enforces spawn quiet zones, semantic rope
clearance, asset dimensions, high-contrast detail clearance through the aiming
band, repeat distance, and decoration-cluster spacing. Every gameplay-facing
wall also receives a full-surface baseline finish: broad color, roughness, and
soft wear continue through head height at low contrast rather than leaving a
blank strip. This baseline is intentionally continuous; isolated, sharp decals
are planned separately and kept away from likely enemy silhouettes. It writes
review JSON/HTML plus a standalone SVG coverage map and never mutates
render, collision, navmesh, or lightmap artifacts. Generated plans hash all four
spatial inputs (`authoring.json`, `collision.glb`, `collision.bin`, and
`nav.bin`) so stale reviews can be detected.

The CLI warns when the result is implausibly sized relative to the player capsule.
If `maps/<name>/authoring.json` already exists, every rebuild validates and merges
it into `meta.json`; hand-authored placements are never reset by mesh conversion.
Use the in-game editor at `/?edit=1` to capture spawn positions/yaw, trace
irregular bomb-site outlines, and place semantic rope volumes in the same meter
coordinate system used by Babylon and the server. For a rope, capture its bottom
with shortcut **4**, move to its top (noclip **N** is useful), choose **Set top
here**, then tune the radius. Rope semantics cannot be recovered reliably from
an STL mesh, so they are deliberately durable hand-authored metadata.

The current Split source is `files/MAPA SPLIT V2.stl`. Keep immutable source files
under `files/`; only generated runtime artifacts belong under `maps/<name>/`.
