import { describe, expect, it } from "vitest";
import {
  decorationPlaneBasis,
  mapDecorationTextureUrl,
  parseMapDecorationManifest,
  transformDecorationPlaneVector,
} from "./map-decoration-manifest";

const validPlacement = {
  id: "mid-decal-1",
  assetId: "mid-decal",
  file: "decoration/mid-decal.png",
  kind: "surface-detail",
  blendMode: "alpha",
  colorSpace: "srgb",
  worldCenterMeters: [-8.47, 4.09, -18.4],
  sizeMeters: [5.2, 0.9],
  gameplayFacingNormal: [0, 0, 1],
  horizontalAxis: [1, 0, 0],
  verticalAxis: [0, 1, 0],
  opacity: 0.85,
};

const validManifest = () => ({
  schemaVersion: 1,
  mapName: "split",
  placements: [{ ...validPlacement }],
});

describe("map decoration manifest", () => {
  it("parses a compact version-one manifest", () => {
    expect(parseMapDecorationManifest(validManifest())).toEqual(validManifest());
    expect(mapDecorationTextureUrl("split", "decoration/mid decal.png"))
      .toBe("/split/decoration/mid%20decal.png");
  });

  it.each([
    ["unknown schema", { schemaVersion: 2 }],
    ["unsafe file", { placements: [{ ...validPlacement, file: "../outside.png" }] }],
    ["invalid blend mode", { placements: [{ ...validPlacement, blendMode: "screen" }] }],
    ["invalid color space", { placements: [{ ...validPlacement, colorSpace: "display-p3" }] }],
    ["invalid opacity", { placements: [{ ...validPlacement, opacity: 1.1 }] }],
    ["invalid dimensions", { placements: [{ ...validPlacement, sizeMeters: [0, 1] }] }],
    [
      "mirrored orientation",
      { placements: [{ ...validPlacement, gameplayFacingNormal: [0, 0, -1] }] },
    ],
  ])("rejects %s", (_label, override) => {
    expect(() => parseMapDecorationManifest({ ...validManifest(), ...override })).toThrow();
  });

  it("rejects duplicate placement identifiers", () => {
    const manifest = validManifest();
    manifest.placements.push({ ...validPlacement });
    expect(() => parseMapDecorationManifest(manifest)).toThrow(/duplicated/u);
  });
});

describe("map decoration orientation", () => {
  it("maps local X, Y, and the BACKSIDE plane's +Z front onto the authored axes", () => {
    const basis = decorationPlaneBasis(
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    );

    expect(transformDecorationPlaneVector(basis, [1, 0, 0])).toEqual([0, 0, -1]);
    expect(transformDecorationPlaneVector(basis, [0, 1, 0])).toEqual([0, 1, 0]);
    expect(transformDecorationPlaneVector(basis, [0, 0, 1])).toEqual([1, 0, 0]);
  });

  it("normalizes harmless export rounding into an orthonormal basis", () => {
    const basis = decorationPlaneBasis(
      [0.999999, 0, -0.000841],
      [0, 1, -0.000024],
      [0.000841, 0.000024, 1],
    );
    const horizontal = transformDecorationPlaneVector(basis, [1, 0, 0]);
    const vertical = transformDecorationPlaneVector(basis, [0, 1, 0]);
    const normal = transformDecorationPlaneVector(basis, [0, 0, 1]);
    const dot = (left: readonly number[], right: readonly number[]) =>
      left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);

    expect(Math.hypot(...horizontal)).toBeCloseTo(1, 10);
    expect(Math.hypot(...vertical)).toBeCloseTo(1, 10);
    expect(Math.hypot(...normal)).toBeCloseTo(1, 10);
    expect(dot(horizontal, vertical)).toBeCloseTo(0, 10);
    expect(dot(horizontal, normal)).toBeCloseTo(0, 10);
    expect(dot(vertical, normal)).toBeCloseTo(0, 10);
    expect(normal[2]).toBeGreaterThan(0.999);
  });
});
