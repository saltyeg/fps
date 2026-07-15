import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildMap } from "./build";
import { importStep } from "./import-step";
import { importStl } from "./import-stl";

const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" name="one-meter-cube" type="model">
      <mesh>
        <vertices>
          <vertex x="0" y="0" z="0"/><vertex x="10000" y="0" z="0"/>
          <vertex x="10000" y="10000" z="0"/><vertex x="0" y="10000" z="0"/>
          <vertex x="0" y="0" z="10000"/><vertex x="10000" y="0" z="10000"/>
          <vertex x="10000" y="10000" z="10000"/><vertex x="0" y="10000" z="10000"/>
        </vertices>
        <triangles>
          <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="3" v3="2"/>
          <triangle v1="4" v2="5" v3="6"/><triangle v1="4" v2="6" v3="7"/>
          <triangle v1="0" v2="1" v3="5"/><triangle v1="0" v2="5" v3="4"/>
          <triangle v1="1" v2="2" v3="6"/><triangle v1="1" v2="6" v3="5"/>
          <triangle v1="2" v2="3" v3="7"/><triangle v1="2" v2="7" v3="6"/>
          <triangle v1="3" v2="0" v3="4"/><triangle v1="3" v2="4" v3="7"/>
        </triangles>
      </mesh>
    </object>
  </resources>
  <build><item objectid="1"/></build>
</model>`;

const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

describe("asset pipeline", () => {
  it("tessellates STEP B-rep geometry and normalizes millimeters to meters", async () => {
    const fixture = fileURLToPath(
      new URL(
        "../node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube%2010x10.stp",
        import.meta.url,
      ),
    );
    const imported = await importStep(fixture);
    const extents = [0, 1, 2].map((axis) => {
      const coordinates = imported.meshes.flatMap((mesh) =>
        [...mesh.positions].filter((_, index) => index % 3 === axis),
      );
      return Math.max(...coordinates) - Math.min(...coordinates);
    });

    expect(imported.sourceKind).toBe("step");
    expect(imported.meshes.length).toBeGreaterThan(0);
    expect(extents).toEqual([
      expect.closeTo(0.01, 5),
      expect.closeTo(0.01, 5),
      expect.closeTo(0.01, 5),
    ]);
  });

  it("imports a unitless binary STL using the measured meters-per-unit scale", async () => {
    const directory = await mkdtemp(join(tmpdir(), "fps-stl-"));
    const sourcePath = join(directory, "fixture.stl");
    const bytes = Buffer.alloc(84 + 50);
    bytes.writeUInt32LE(1, 80);
    // One Z-up triangle: its 2-unit height should become 1.5 m in runtime Y.
    const vertices = [0, 0, 0, 2, 0, 0, 0, 0, 2];
    vertices.forEach((value, index) => bytes.writeFloatLE(value, 84 + 12 + index * 4));
    await writeFile(sourcePath, bytes);

    const imported = await importStl(sourcePath, 0.75);
    expect(imported.sourceKind).toBe("stl");
    expect(imported.sourceUnit).toBe("unitless model unit");
    expect(Math.max(...imported.meshes[0]!.positions)).toBeCloseTo(1.5, 5);
  });

  it("normalizes a 3MF to meters and emits valid visual/collision GLBs", async () => {
    const directory = await mkdtemp(join(tmpdir(), "fps-map-"));
    const sourcePath = join(directory, "fixture.3mf");
    await writeFile(
      sourcePath,
      zipSync({
        "_rels/.rels": strToU8(relationships),
        "3D/3dmodel.model": strToU8(model),
      }),
    );
    const result = await buildMap({
      inputPath: sourcePath,
      mapName: "fixture",
      outputRoot: join(directory, "maps"),
      scale: 1,
    });

    expect(result.visual.triangleCount).toBe(12);
    expect(result.collision.triangleCount).toBe(12);
    expect(result.metadata.source.declaredUnit).toBe("millimeter");
    expect(result.metadata.geometry.bounds.max[1]).toBeCloseTo(10, 5);
    expect(result.metadata.geometry.bounds.max[0] - result.metadata.geometry.bounds.min[0]).toBeCloseTo(10, 5);
    expect(result.metadata.playerScaleReference).toMatchObject({
      plausible: false,
      mapHeightInCapsules: expect.closeTo(10 / 1.8, 5),
      largestDimensionInCapsules: expect.closeTo(10 / 1.8, 5),
    });
    expect(result.metadata.playerScaleReference.warning).toContain("--scale-calibration");
    expect((await stat(join(result.outputDirectory, "nav.bin"))).size).toBeGreaterThan(0);
    expect((await stat(join(result.outputDirectory, "collision.bin"))).size).toBeGreaterThan(40);
    expect(
      JSON.parse(await readFile(join(result.outputDirectory, "authoring.json"), "utf8")),
    ).toEqual({
      schemaVersion: 2,
      mapName: "fixture",
      spawnPoints: [],
      bombSites: [],
      ropes: [],
    });
    expect(JSON.parse(await readFile(join(result.outputDirectory, "meta.json"), "utf8"))).toEqual(
      result.metadata,
    );

    const authored = {
      schemaVersion: 2 as const,
      mapName: "fixture",
      spawnPoints: [
        { id: "attacker-1", team: "attackers" as const, position: [1, 0, 2] as const, yaw: 0 },
      ],
      bombSites: [
        {
          id: "site-a",
          label: "A",
          vertices: [[1, 2], [7, 2], [7, 8], [1, 8]] as const,
          minimumY: 0,
          maximumY: 2,
        },
      ],
      ropes: [
        { id: "rope-mid", x: 4, z: 5, minimumY: 0, maximumY: 6, radius: 0.75 },
      ],
    };
    await writeFile(
      join(result.outputDirectory, "authoring.json"),
      `${JSON.stringify(authored)}\n`,
    );
    const rebuilt = await buildMap({
      inputPath: sourcePath,
      mapName: "fixture",
      outputRoot: join(directory, "maps"),
      scale: 1,
      scaleCalibration: "10 m fixture checked against the 1.8 m capsule",
    });
    expect(rebuilt.metadata.playerScaleReference.plausible).toBe(true);
    expect(rebuilt.metadata.spawnPoints).toEqual(authored.spawnPoints);
    expect(rebuilt.metadata.bombSites).toEqual(authored.bombSites);
    expect(rebuilt.metadata.ropes).toEqual(authored.ropes);
  });
});
