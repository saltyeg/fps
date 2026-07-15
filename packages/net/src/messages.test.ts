import { describe, expect, it } from "vitest";
import { inputCommandSchema } from "./messages";

const command = {
  playerId: "player-1",
  tick: 1,
  move: { x: 0, y: 0 },
  yaw: 0,
  pitch: 0,
  buttons: { fire: false, jump: false, crouch: false, walk: false, use: false },
};

describe("input command wire schema", () => {
  it("accepts all four equipment slots and rejects invented slots", () => {
    for (const equip of ["primary", "secondary", "knife", "spike"] as const) {
      expect(inputCommandSchema.safeParse({ ...command, equip }).success).toBe(true);
    }
    expect(inputCommandSchema.safeParse({ ...command, equip: "ability" }).success).toBe(false);
  });
});
