import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { loadDecorationPlan, type DecorationAsset } from "./decoration-plan";

type AssetInspection = Readonly<{
  id: string;
  kind: DecorationAsset["kind"];
  file: string;
  bytes: number;
  format: "png" | "svg";
  dimensions?: readonly [number, number];
  hasAlpha?: boolean;
  approval: DecorationAsset["approval"];
}>;

const inspectAsset = async (
  mapDirectory: string,
  asset: DecorationAsset,
): Promise<AssetInspection> => {
  const path = join(mapDirectory, asset.file);
  const extension = extname(path).toLowerCase();
  const bytes = (await stat(path)).size;
  if (extension === ".svg") {
    const contents = await readFile(path, "utf8");
    if (!/<svg(?:\s|>)/u.test(contents)) {
      throw new Error(`Decoration asset ${asset.id} is not a valid SVG document`);
    }
    return {
      id: asset.id,
      kind: asset.kind,
      file: asset.file,
      bytes,
      format: "svg",
      approval: asset.approval,
    };
  }
  if (extension === ".png") {
    const contents = await readFile(path);
    const pngSignature = "89504e470d0a1a0a";
    if (contents.length < 26 || contents.subarray(0, 8).toString("hex") !== pngSignature) {
      throw new Error(`Decoration asset ${asset.id} is not a valid PNG document`);
    }
    const width = contents.readUInt32BE(16);
    const height = contents.readUInt32BE(20);
    const colorType = contents[25];
    const hasAlpha = colorType === 4 || colorType === 6;
    if (asset.blendMode === "alpha" && !hasAlpha) {
      throw new Error(`Alpha-blended decoration asset ${asset.id} has no alpha channel`);
    }
    return {
      id: asset.id,
      kind: asset.kind,
      file: asset.file,
      bytes,
      format: "png",
      dimensions: [width, height],
      hasAlpha,
      approval: asset.approval,
    };
  }
  throw new Error(`Decoration asset ${asset.id} uses unsupported format ${extension}`);
};

const valueAfter = (args: readonly string[], flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const args = process.argv.slice(2);
const invocationDirectory = process.env.INIT_CWD ?? process.cwd();
const mapDirectory = resolve(
  invocationDirectory,
  valueAfter(args, "--map-dir") ?? "maps/split",
);
const plan = await loadDecorationPlan(mapDirectory);
const assets = await Promise.all(
  plan.assets.map((asset) => inspectAsset(mapDirectory, asset)),
);
process.stdout.write(
  `${JSON.stringify(
    {
      mapDirectory,
      mapName: plan.mapName,
      stage: plan.stage,
      assets,
      pendingApproval: assets
        .filter((asset) => asset.approval === "pending")
        .map((asset) => asset.id),
      placements: plan.placements.length,
    },
    null,
    2,
  )}\n`,
);
