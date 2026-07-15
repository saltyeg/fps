import { PBRMaterial, Texture, type AbstractMesh, type Scene } from "@babylonjs/core";
import { NoiseProceduralTexture } from "@babylonjs/core/Materials/Textures/Procedurals/noiseProceduralTexture";

export const WEATHERED_SURFACE_FINISH = Object.freeze({
  textureSize: 512,
  brightness: 0.84,
  octaves: 3,
  persistence: 0.62,
  uvScale: 8,
  metallic: 0.015,
  roughness: 0.91,
});

/**
 * Gives geometry-only CAD a continuous, quiet material read before authored
 * decals are layered on top. The texture uses the coherent second UV channel
 * produced by the lightmap pipeline, so variation spans wall faces instead of
 * exposing the source STL's individual triangles.
 */
export const applyWeatheredSurfaceFinish = (
  meshes: readonly AbstractMesh[],
  scene: Scene,
): NoiseProceduralTexture | undefined => {
  const materials = new Set<PBRMaterial>();
  for (const mesh of meshes) {
    if (mesh.material instanceof PBRMaterial) materials.add(mesh.material);
  }
  if (materials.size === 0) return undefined;

  const texture = new NoiseProceduralTexture(
    "weathered-transit-concrete",
    WEATHERED_SURFACE_FINISH.textureSize,
    scene,
  );
  texture.coordinatesIndex = 1;
  texture.uScale = WEATHERED_SURFACE_FINISH.uvScale;
  texture.vScale = WEATHERED_SURFACE_FINISH.uvScale;
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.brightness = WEATHERED_SURFACE_FINISH.brightness;
  texture.octaves = WEATHERED_SURFACE_FINISH.octaves;
  texture.persistence = WEATHERED_SURFACE_FINISH.persistence;
  texture.animationSpeedFactor = 0;

  for (const material of materials) {
    material.albedoTexture = texture;
    material.metallic = WEATHERED_SURFACE_FINISH.metallic;
    material.roughness = WEATHERED_SURFACE_FINISH.roughness;
  }
  return texture;
};
