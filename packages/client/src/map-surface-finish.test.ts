import { describe, expect, it } from "vitest";
import { WEATHERED_SURFACE_FINISH } from "./map-surface-finish";

describe("weathered map surface finish", () => {
  it("keeps broad wall variation subtle and rough", () => {
    expect(WEATHERED_SURFACE_FINISH.brightness).toBeGreaterThanOrEqual(0.82);
    expect(WEATHERED_SURFACE_FINISH.brightness).toBeLessThan(1);
    expect(WEATHERED_SURFACE_FINISH.roughness).toBeGreaterThanOrEqual(0.85);
    expect(WEATHERED_SURFACE_FINISH.metallic).toBeLessThanOrEqual(0.05);
  });

  it("uses low-frequency coherent noise instead of per-triangle color", () => {
    expect(WEATHERED_SURFACE_FINISH.octaves).toBeLessThanOrEqual(4);
    expect(WEATHERED_SURFACE_FINISH.uvScale).toBeLessThanOrEqual(10);
  });
});
