import { Matrix, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { rightHandedCameraRotation } from "./view";

describe("right-handed camera mapping", () => {
  it.each([
    { yaw: 0, pitch: 0 },
    { yaw: Math.PI / 2, pitch: 0 },
    { yaw: 0, pitch: -0.2 },
  ])("matches the shared +Z-forward aim vector at yaw $yaw pitch $pitch", ({ yaw, pitch }) => {
    const rotation = rightHandedCameraRotation(yaw, pitch);
    const cameraForward = Vector3.TransformNormal(
      new Vector3(0, 0, -1),
      Matrix.RotationYawPitchRoll(rotation.y, rotation.x, rotation.z),
    );
    const pitchCosine = Math.cos(pitch);
    expect(cameraForward.x).toBeCloseTo(Math.sin(yaw) * pitchCosine, 6);
    expect(cameraForward.y).toBeCloseTo(-Math.sin(pitch), 6);
    expect(cameraForward.z).toBeCloseTo(Math.cos(yaw) * pitchCosine, 6);
  });
});
