import { describe, expect, it } from "vitest";
import {
  isNoclipToggleKey,
  mouseLookAfterDelta,
  shouldCaptureGameplayMouse,
  weaponSlotForKey,
} from "./input";

describe("FPS mouse look", () => {
  it("turns camera-right on positive X and looks up on negative browser Y", () => {
    const look = mouseLookAfterDelta(0, 0, 20, -20);
    // With the right-handed camera facing +Z at yaw zero, camera-right is -X,
    // which corresponds to a negative shared yaw.
    expect(look.yaw).toBeLessThan(0);
    expect(look.pitch).toBeLessThan(0);
  });

  it("uses the doubled default sensitivity", () => {
    const look = mouseLookAfterDelta(0, 0, 1, 0);
    expect(look.yaw).toBeCloseTo((-0.07 * 0.7 * Math.PI) / 180, 10);
  });

  it("clamps pitch before the vertical singularity", () => {
    expect(mouseLookAfterDelta(0, 0, 0, 1_000_000).pitch).toBeCloseTo(
      Math.PI * 0.495,
    );
    expect(mouseLookAfterDelta(0, 0, 0, -1_000_000).pitch).toBeCloseTo(
      -Math.PI * 0.495,
    );
  });
});

describe("FPS mouse buttons", () => {
  it("does not turn editor or menu clicks into shots", () => {
    expect(shouldCaptureGameplayMouse(false)).toBe(false);
    expect(shouldCaptureGameplayMouse(true)).toBe(true);
  });
});

describe("noclip key", () => {
  it("maps N and no other movement key to the debug toggle", () => {
    expect(isNoclipToggleKey("KeyN")).toBe(true);
    expect(isNoclipToggleKey("KeyW")).toBe(false);
  });
});

describe("weapon slot keys", () => {
  it("maps the four Valorant equipment slots", () => {
    expect(weaponSlotForKey("Digit1")).toBe("primary");
    expect(weaponSlotForKey("Digit2")).toBe("secondary");
    expect(weaponSlotForKey("Digit3")).toBe("knife");
    expect(weaponSlotForKey("Digit4")).toBe("spike");
    expect(weaponSlotForKey("Digit5")).toBeUndefined();
  });
});
