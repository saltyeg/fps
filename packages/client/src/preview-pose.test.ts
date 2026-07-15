import { describe, expect, it } from "vitest";
import { parsePreviewPose } from "./preview-pose";

describe("offline environment-art preview pose", () => {
  it("parses a position with optional look angles", () => {
    expect(parsePreviewPose("-8.5,2.5,-12,3.1416,-0.1")).toEqual({
      position: { x: -8.5, y: 2.5, z: -12 },
      yaw: 3.1416,
      pitch: -0.1,
    });
    expect(parsePreviewPose("1,2,3")).toEqual({
      position: { x: 1, y: 2, z: 3 },
      yaw: 0,
      pitch: 0,
    });
  });

  it("rejects malformed preview coordinates", () => {
    expect(parsePreviewPose(null)).toBeUndefined();
    expect(parsePreviewPose("1,2")).toBeUndefined();
    expect(parsePreviewPose("1,2,nope")).toBeUndefined();
  });
});
