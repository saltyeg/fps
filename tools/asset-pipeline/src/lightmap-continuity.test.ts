import { Document } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { measureLightmapContinuity } from "./lightmap-continuity";

const square = (continuous: boolean): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor()
    .setType("VEC3")
    .setArray(new Float32Array([
      0, 0, 0, 1, 0, 0, 1, 1, 0,
      0, 0, 0, 1, 1, 0, 0, 1, 0,
    ]))
    .setBuffer(buffer);
  const uvs = document.createAccessor()
    .setType("VEC2")
    .setArray(new Float32Array(continuous
      ? [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]
      : [0, 0, 1, 0, 1, 1, 0.2, 0.2, 0.8, 0.8, 0.2, 0.8]))
    .setBuffer(buffer);
  const indices = document.createAccessor()
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2, 3, 4, 5]))
    .setBuffer(buffer);
  const primitive = document.createPrimitive()
    .setAttribute("POSITION", positions)
    .setAttribute("TEXCOORD_1", uvs)
    .setIndices(indices);
  document.createScene().addChild(document.createNode().setMesh(document.createMesh().addPrimitive(primitive)));
  return document;
};

describe("lightmap UV continuity", () => {
  it("detects disconnected UVs across a shared geometric edge", () => {
    expect(measureLightmapContinuity(square(false))).toMatchObject({
      sharedEdges: 1,
      continuousEdges: 0,
      continuity: 0,
    });
  });

  it("accepts a continuous UV edge even when STL-style vertices are duplicated", () => {
    expect(measureLightmapContinuity(square(true))).toMatchObject({
      sharedEdges: 1,
      continuousEdges: 1,
      continuity: 1,
    });
  });
});
