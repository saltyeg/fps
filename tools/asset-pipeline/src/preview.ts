import { spawn } from "node:child_process";
import { access, copyFile, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getBounds, NodeIO } from "@gltf-transform/core";

const run = (command: string, args: readonly string[]): Promise<void> =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...args], { stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} exited with code ${code ?? "unknown"}`));
    });
  });

const valueAfter = (args: readonly string[], flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const args = process.argv.slice(2);
const mapValue = valueAfter(args, "--map-dir");
if (!mapValue) {
  throw new Error("Usage: pnpm preview:map -- --map-dir maps/<name>");
}
const mapDirectory = resolve(process.env.INIT_CWD ?? process.cwd(), mapValue);
const blender = process.env.BLENDER_PATH ?? await (async () => {
  const macAppBinary = "/Applications/Blender.app/Contents/MacOS/Blender";
  try {
    await access(macAppBinary);
    return macAppBinary;
  } catch {
    return "blender";
  }
})();

const visual = join(mapDirectory, "visual.glb");
const preAuthoring = join(mapDirectory, "visual.pre-authoring.glb");
const source = await access(preAuthoring).then(() => preAuthoring).catch(() => visual);
const temporary = join(mapDirectory, "visual.material-preview.glb");
const metadataPath = join(mapDirectory, "meta.json");
const metadata = JSON.parse(await readFile(metadataPath, "utf8")) as {
  geometry: {
    triangleCount: number;
    bounds: {
      min: readonly [number, number, number];
      max: readonly [number, number, number];
    };
  };
  artifacts: { lightmap: string | null };
  artApproval?: { materials: "preview"; lightmap: "pending" };
};
const script = join(dirname(fileURLToPath(import.meta.url)), "../blender/preview_materials.py");
await run(blender, [
  "--background",
  "--python-exit-code",
  "1",
  "--python",
  script,
  "--",
  source,
  temporary,
]);

const document = await new NodeIO().read(temporary);
if (document.getRoot().listMaterials().length < 4) {
  throw new Error("Material preview did not export the expected surface palette");
}
const triangleCount = document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())
  .reduce((sum, primitive) => sum + (primitive.getIndices()?.getCount() ?? 0) / 3, 0);
if (triangleCount !== metadata.geometry.triangleCount) {
  throw new Error(
    `Material preview changed triangle count from ${metadata.geometry.triangleCount} to ${triangleCount}`,
  );
}
const scene = document.getRoot().listScenes()[0];
if (!scene) throw new Error("Material preview contains no scene");
const bounds = getBounds(scene);
for (const edge of ["min", "max"] as const) {
  for (let axis = 0; axis < 3; axis += 1) {
    if (Math.abs(bounds[edge][axis]! - metadata.geometry.bounds[edge][axis]!) > 0.001) {
      throw new Error(`Material preview changed the map's ${edge}[${axis}] world-space bound`);
    }
  }
}

await copyFile(visual, join(mapDirectory, "visual.pre-preview.glb"));
await rename(temporary, visual);
metadata.artifacts.lightmap = null;
metadata.artApproval = { materials: "preview", lightmap: "pending" };
await writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
