# Split STL scale calibration

`files/MAPA SPLIT V2.stl` is unitless print geometry. Its raw bounds are
144.4696 × 136.0164 × 18 model units, so interpreting the coordinates as
millimeters would make it unusably small.

## Chosen conversion

Use **0.825 meters per STL model unit**.

- Repeated crate-like horizontal surfaces are approximately 2.5 × 2.5 model
  units and approximately 2.0 units above their surrounding floor.
- The supplied visual reference describes these crates as slightly below head
  height. Calibrating that 2.0-unit rise to 1.65 m places it 0.15 m below the
  project's 1.8 m standing capsule: `1.65 / 2.0 = 0.825 m/unit`.
- This produces a 119.19 × 112.21 m footprint and 14.85 m overall vertical
  extent. A community traversal measurement estimated a Valorant map at about
  120 × 120 m, which is a useful independent sanity check:
  <https://www.reddit.com/r/VALORANT/comments/ha5gny/what_is_the_map_size_in_mileskm/>
- Riot's environment-art notes confirm that map detail is deliberately judged
  relative to player height, supporting the chosen calibration method:
  <https://playvalorant.com/en-us/news/dev/the-art-of-valorant-map-environments/>

## Confidence and validation

This is a derived starting scale, not authoritative source data. A reasonable
pre-walk range is 0.78–0.85 m/unit. Lock it only after a first-person check:

1. Stand the 1.8 m capsule next to several of the identified crates at different
   elevations; their tops should be below the camera/head, but not crouch cover.
2. Time a straight run across a known route at 5.4 m/s and compare it with
   captured Valorant traversal time.
3. Check door widths, stair risers, railings, and sightline distances. If all
   disagree in the same direction, rebuild with a revised `--scale` value rather
   than scaling Babylon nodes at runtime.

Rebuild command:

```sh
pnpm build:map -- --name split --input "files/MAPA SPLIT V2.stl" \
  --scale 0.825 \
  --translate "-103.125,-5.775,77.5" \
  --scale-note "2.0-unit cover calibrated to 1.65 m; footprint cross-check ~120 m"
```

The translation maps measured STL point `(125, 100, 7)` (source Z-up) to
runtime point `(0, 0, -5)`, the default attacker spawn.
Spawn and site placement is maintained separately in `maps/split/authoring.json`
and can be edited while walking the map at <http://localhost:5173/?edit=1>.
