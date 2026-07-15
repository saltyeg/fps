import { describe, expect, it } from "vitest";
import { parseMapAuthoring } from "./map-authoring";

describe("map authoring", () => {
  it("validates authored rope climb volumes", () => {
    const result = parseMapAuthoring({
      schemaVersion: 2,
      mapName: "split",
      spawnPoints: [],
      bombSites: [],
      ropes: [
        { id: "rope-mid", x: 1, z: 2, minimumY: 0, maximumY: 6, radius: 0.75 },
      ],
    });
    expect(result.ropes).toEqual([
      { id: "rope-mid", x: 1, z: 2, minimumY: 0, maximumY: 6, radius: 0.75 },
    ]);
  });

  it("validates spawns and irregular polygon bomb sites", () => {
    const result = parseMapAuthoring({
      schemaVersion: 2,
      mapName: "split",
      spawnPoints: [
        { id: "atk-1", team: "attackers", position: [1, 2, 3], yaw: 0.5 },
      ],
      bombSites: [
        {
          id: "site-a",
          label: "A",
          vertices: [[1, 1], [7, 1], [6, 4], [3, 6], [1, 4]],
          minimumY: 0,
          maximumY: 2,
        },
      ],
    });
    expect(result.schemaVersion).toBe(2);
    expect(result.bombSites[0]?.vertices).toHaveLength(5);
    expect(result.spawnPoints[0]?.position).toEqual([1, 2, 3]);
  });

  it("migrates legacy rectangular sites and discards obsolete buy zones", () => {
    const result = parseMapAuthoring({
      schemaVersion: 1,
      mapName: "split",
      spawnPoints: [],
      buyZones: [{ id: "obsolete" }],
      bombSites: [
        { id: "site-a", label: "A", center: [4, 1, 5], size: [6, 2, 4], yaw: 0 },
      ],
    });
    expect(result).not.toHaveProperty("buyZones");
    expect(result.bombSites[0]).toMatchObject({
      id: "site-a",
      minimumY: 0,
      maximumY: 2,
      vertices: [[1, 3], [7, 3], [7, 7], [1, 7]],
    });
  });

  it("rejects duplicate ids, degenerate outlines, and invalid height ranges", () => {
    expect(() =>
      parseMapAuthoring({
        schemaVersion: 2,
        mapName: "split",
        spawnPoints: [
          { id: "same", team: "attackers", position: [0, 0, 0], yaw: 0 },
          { id: "same", team: "defenders", position: [1, 0, 0], yaw: 0 },
        ],
        bombSites: [],
      }),
    ).toThrow("duplicate id");
    expect(() =>
      parseMapAuthoring({
        schemaVersion: 2,
        mapName: "split",
        spawnPoints: [],
        bombSites: [{
          id: "site-a",
          label: "A",
          vertices: [[0, 0], [1, 1], [2, 2]],
          minimumY: 0,
          maximumY: 2,
        }],
      }),
    ).toThrow("non-zero area");
    expect(() =>
      parseMapAuthoring({
        schemaVersion: 2,
        mapName: "split",
        spawnPoints: [],
        bombSites: [{
          id: "site-a",
          label: "A",
          vertices: [[0, 0], [2, 0], [0, 2]],
          minimumY: 2,
          maximumY: 2,
        }],
      }),
    ).toThrow("greater than minimumY");
  });
});
