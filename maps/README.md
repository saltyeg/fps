# Generated maps

Each map directory is produced by `pnpm build:map` and contains runtime artifacts.
Do not hand-edit GLBs. Edit source CAD/authoring data and rebuild instead.

The Split STL source is retained under `files/`; `maps/split/` is its generated
runtime form. Its current 0.825 m/model-unit calibration comes from repeated
2.0-unit-high crate features treated as 1.65 m cover, cross-checked against an
approximately 120 m map footprint. See `docs/split-scale-calibration.md` and
validate the assumption in first person before locking competitive metrics.
