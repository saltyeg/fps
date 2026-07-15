import { describe, expect, it } from "vitest";
import { createBoxArenaWorld, createSimulationState } from "@fps/shared";
import {
  createRadarProjection,
  orientRadarPoint,
  projectRadarPoint,
  radarHeadingVector,
  radarPlayerContacts,
  radarSpikeContact,
} from "./radar";

describe("radar projection", () => {
  it("projects world positions into a north-up square without distorting the map", () => {
    const projection = createRadarProjection(createBoxArenaWorld());

    expect(projectRadarPoint(projection, { x: -12, z: 12 })).toEqual({ x: 0, y: 0 });
    expect(projectRadarPoint(projection, { x: 12, z: -12 })).toEqual({ x: 1, y: 1 });
    expect(projectRadarPoint(projection, { x: 0, z: 0 })).toEqual({ x: 0.5, y: 0.5 });
    expect(radarHeadingVector(0)).toEqual({ x: 0, y: -1 });
  });

  it("rotates the complete radar 180 degrees for attackers", () => {
    expect(orientRadarPoint({ x: 0.25, y: 0.1 }, "defenders")).toEqual({ x: 0.25, y: 0.1 });
    expect(orientRadarPoint({ x: 0.25, y: 0.1 }, "attackers")).toEqual({ x: 0.75, y: 0.9 });
    expect(radarHeadingVector(0, "attackers")).toEqual({ x: 0, y: 1 });
  });

  it("shows living teammates but never leaks authoritative enemy positions", () => {
    const base = createSimulationState(["local", "enemy", "teammate"]);
    const state = {
      ...base,
      players: {
        ...base.players,
        teammate: { ...base.players.teammate!, team: "attackers" as const },
      },
    };

    expect(radarPlayerContacts(state, "local").map((contact) => contact.id)).toEqual([
      "teammate",
      "local",
    ]);
  });

  it("shows dropped spike only to attackers and planted spike to both teams", () => {
    const base = createSimulationState(["attacker", "defender"]);
    const position = { x: 2, y: 0, z: 3 };
    const dropped = {
      ...base,
      round: {
        ...base.round,
        spike: {
          status: "dropped" as const,
          position,
          progressTicks: 0,
          defuseCheckpointTicks: 0,
        },
      },
    };

    expect(radarSpikeContact(dropped, "attacker")).toEqual({ position, planted: false });
    expect(radarSpikeContact(dropped, "defender")).toBeUndefined();
    const planted = {
      ...dropped,
      round: { ...dropped.round, spike: { ...dropped.round.spike, status: "planted" as const } },
    };
    expect(radarSpikeContact(planted, "defender")).toEqual({ position, planted: true });
  });
});
