import { describe, expect, it } from "vitest";
import { createPlayerState, type SimulationEvent } from "@fps/shared";
import { combatFeedbackForEvent, deathPresentation } from "./combat-feedback";

describe("combat feedback presentation", () => {
  it("distinguishes a local headshot from ordinary damage", () => {
    const event: SimulationEvent = {
      type: "hit",
      tick: 4,
      shooterId: "local",
      targetId: "target",
      region: "head",
      damage: 160,
      remainingHealth: 0,
      point: { x: 0, y: 1.6, z: 10 },
    };
    expect(combatFeedbackForEvent(event, "local")).toEqual({
      label: "HEADSHOT · 160",
      tone: "headshot",
    });
    expect(combatFeedbackForEvent(event, "someone-else")).toBeUndefined();
  });

  it("gives kills precedence when hit and kill events arrive together", () => {
    const event: SimulationEvent = {
      type: "kill",
      tick: 4,
      killerId: "local",
      victimId: "target",
      region: "head",
    };
    expect(combatFeedbackForEvent(event, "local")).toEqual({
      label: "HEADSHOT ELIMINATION",
      tone: "kill",
    });
  });

  it("shows an offline respawn countdown but waits for the next network round", () => {
    const dead = { ...createPlayerState("local"), alive: false, respawnTicksRemaining: 64 };
    expect(deathPresentation(dead, false)).toEqual({
      hidden: false,
      detail: "Respawning in 1.0s",
    });
    expect(deathPresentation(dead, true)).toEqual({
      hidden: false,
      detail: "Waiting for the next round",
    });
    expect(deathPresentation({ ...dead, alive: true }, false).hidden).toBe(true);
  });
});
