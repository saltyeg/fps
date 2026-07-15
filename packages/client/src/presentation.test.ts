import { describe, expect, it } from "vitest";
import {
  IDLE_VIEWMODEL_STATE,
  advanceViewmodel,
  applyViewmodelShot,
  roundAnnouncementForEvent,
  viewmodelProfile,
} from "./presentation";

describe("viewmodel presentation", () => {
  it("adds deterministic alternating recoil and decays back toward rest", () => {
    const first = applyViewmodelShot(IDLE_VIEWMODEL_STATE, 0);
    const second = applyViewmodelShot(IDLE_VIEWMODEL_STATE, 1);
    expect(first.lateral).toBeGreaterThan(0);
    expect(second.lateral).toBeLessThan(0);
    expect(advanceViewmodel(first, 0.25).kick).toBeLessThan(first.kick);
    expect(advanceViewmodel(first, 0.25).flash).toBeLessThan(0.001);
  });

  it("uses a compact, stockless profile for secondary weapons", () => {
    expect(viewmodelProfile("sheriff")).toMatchObject({ hasStock: false });
    expect(viewmodelProfile("sheriff").scale.z).toBeLessThan(viewmodelProfile("vandal").scale.z);
  });
});

describe("round announcements", () => {
  it("presents round and match winners", () => {
    expect(roundAnnouncementForEvent({
      type: "roundTransition",
      tick: 64,
      phase: "roundEnd",
      roundNumber: 3,
      winner: "defenders",
    })).toMatchObject({ title: "DEFENDERS WIN", tone: "defenders" });
    expect(roundAnnouncementForEvent({
      type: "roundTransition",
      tick: 128,
      phase: "matchEnd",
      roundNumber: 13,
      winner: "attackers",
    })).toMatchObject({ title: "ATTACKERS WIN THE MATCH", detail: "MATCH COMPLETE" });
  });

  it("announces spike plants, defuses, and detonations", () => {
    expect(roundAnnouncementForEvent({
      type: "spikePlanted",
      tick: 64,
      playerId: "attacker",
      siteId: "a",
      position: { x: 0, y: 0, z: 0 },
    })).toMatchObject({ title: "SPIKE PLANTED", tone: "attackers" });
    expect(roundAnnouncementForEvent({
      type: "spikeDefused",
      tick: 128,
      playerId: "defender",
    })).toMatchObject({ title: "SPIKE DEFUSED", tone: "defenders" });
    expect(roundAnnouncementForEvent({
      type: "spikeDetonated",
      tick: 192,
      position: { x: 0, y: 0, z: 0 },
    })).toMatchObject({ title: "SPIKE DETONATED", tone: "attackers" });
  });
});
