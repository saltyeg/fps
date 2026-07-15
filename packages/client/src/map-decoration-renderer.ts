import {
  Color3,
  Constants,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  Texture,
  Vector3,
} from "@babylonjs/core";
import type { Scene } from "@babylonjs/core";
import {
  decorationPlaneBasis,
  mapDecorationTextureUrl,
  type MapDecorationManifest,
  type MapDecorationPlacement,
} from "./map-decoration-manifest";

export type RenderedMapDecorations = Readonly<{
  meshes: readonly Mesh[];
  materials: readonly StandardMaterial[];
  textures: readonly Texture[];
  dispose: () => void;
}>;

const materialKey = (placement: MapDecorationPlacement): string => JSON.stringify([
  placement.file,
  placement.colorSpace,
  placement.blendMode,
  placement.opacity,
]);

const rotationForPlacement = (placement: MapDecorationPlacement): Quaternion => {
  const basis = decorationPlaneBasis(
    placement.horizontalAxis,
    placement.verticalAxis,
    placement.gameplayFacingNormal,
  );
  const matrix = Matrix.Identity();
  Matrix.FromXYZAxesToRef(
    Vector3.FromArray(basis.horizontalAxis),
    Vector3.FromArray(basis.verticalAxis),
    Vector3.FromArray(basis.frontNormal),
    matrix,
  );
  return Quaternion.FromRotationMatrix(matrix);
};

const createMaterial = (
  scene: Scene,
  mapName: string,
  placement: MapDecorationPlacement,
  texture: Texture,
): StandardMaterial => {
  const result = new StandardMaterial(
    `map-decoration-material:${mapName}:${placement.assetId}:${placement.blendMode}`,
    scene,
  );
  result.diffuseColor = Color3.White();
  result.emissiveColor = Color3.White();
  result.specularColor = Color3.Black();
  result.disableLighting = true;
  result.diffuseTexture = texture;
  result.emissiveTexture = texture;
  result.useAlphaFromDiffuseTexture = placement.blendMode === "alpha";
  result.alpha = placement.blendMode === "opaque" ? 1 : placement.opacity;
  result.alphaMode = placement.blendMode === "multiply"
    ? Constants.ALPHA_MULTIPLY
    : Constants.ALPHA_COMBINE;
  result.transparencyMode = placement.blendMode === "opaque"
    ? Material.MATERIAL_OPAQUE
    : Material.MATERIAL_ALPHABLEND;
  result.backFaceCulling = false;
  result.disableDepthWrite = placement.blendMode !== "opaque";
  result.zOffset = -1;
  return result;
};

/**
 * Creates one properly oriented, non-interactive plane for every validated placement.
 * The manifest center already includes the wall-normal offset; no positional offset is added here.
 */
export const renderMapDecorations = (
  scene: Scene,
  manifest: MapDecorationManifest,
): RenderedMapDecorations => {
  const texturesByKey = new Map<string, Texture>();
  const materialsByKey = new Map<string, StandardMaterial>();
  const meshes: Mesh[] = [];

  for (const placement of manifest.placements) {
    const textureKey = `${placement.colorSpace}:${placement.file}`;
    let texture = texturesByKey.get(textureKey);
    if (!texture) {
      texture = new Texture(
        mapDecorationTextureUrl(manifest.mapName, placement.file),
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      texture.name = `map-decoration-texture:${manifest.mapName}:${placement.assetId}`;
      texture.gammaSpace = placement.colorSpace === "srgb";
      texture.hasAlpha = placement.blendMode === "alpha";
      texture.wrapU = Texture.CLAMP_ADDRESSMODE;
      texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 4;
      texturesByKey.set(textureKey, texture);
    } else if (placement.blendMode === "alpha") {
      // A reused texture may be referenced by both modes; preserve its alpha channel in that case.
      texture.hasAlpha = true;
    }

    const key = materialKey(placement);
    let material = materialsByKey.get(key);
    if (!material) {
      material = createMaterial(scene, manifest.mapName, placement, texture);
      materialsByKey.set(key, material);
    }

    // BACKSIDE reverses the generated plane's local -Z front to +Z. That makes the manifest's
    // right-handed horizontal/vertical/normal basis a proper rotation rather than a reflection.
    const mesh = MeshBuilder.CreatePlane(
      `map-decoration:${placement.id}`,
      {
        width: placement.sizeMeters[0],
        height: placement.sizeMeters[1],
        sideOrientation: Mesh.BACKSIDE,
      },
      scene,
    );
    mesh.position = Vector3.FromArray(placement.worldCenterMeters);
    mesh.rotationQuaternion = rotationForPlacement(placement);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.receiveShadows = false;
    meshes.push(mesh);
  }

  let disposed = false;
  return {
    meshes,
    materials: [...materialsByKey.values()],
    textures: [...texturesByKey.values()],
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const mesh of meshes) mesh.dispose();
      for (const material of materialsByKey.values()) material.dispose(false, false);
      for (const texture of texturesByKey.values()) texture.dispose();
    },
  };
};
