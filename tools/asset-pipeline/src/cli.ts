import { resolve } from "node:path";
import { buildMap } from "./build";

const usage = `Build CAD geometry into browser-ready map artifacts.

Usage:
  pnpm build:map -- --name <map-name> --input <file.step|file.3mf|file.stl> [options]

Options:
  --output-root <path>  Artifact root (default: maps)
  --scale <number>      Extra scale after unit normalization (default: 1)
  --scale-note <text>   Record the evidence used to choose the scale
  --translate <x,y,z>   Bake a runtime-space translation in meters (default: 0,0,0)
  --attacker-spawn <x,y,z>  Runtime-space attacker spawn
  --defender-spawn <x,y,z>  Runtime-space defender spawn
  --help                Show this help
`;

const valueAfter = (args: readonly string[], flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const vectorAfter = (
  args: readonly string[],
  flag: string,
): readonly [number, number, number] | undefined => {
  const raw = valueAfter(args, flag);
  if (!raw) return undefined;
  const values = raw.split(",").map(Number);
  if (values.length !== 3 || values.some((value) => !Number.isFinite(value))) {
    throw new Error(`${flag} must be three comma-separated numbers`);
  }
  return values as [number, number, number];
};

const args = process.argv.slice(2);
if (args.includes("--help")) {
  process.stdout.write(usage);
  process.exit(0);
}
const mapName = valueAfter(args, "--name");
const inputArgument = valueAfter(args, "--input");
if (!mapName || !inputArgument) {
  process.stderr.write(usage);
  process.exitCode = 1;
} else {
  // pnpm filters execute scripts from the selected package. INIT_CWD preserves
  // the directory from which the user invoked the root-level command.
  const invocationDirectory = process.env.INIT_CWD ?? process.cwd();
  const inputPath = resolve(invocationDirectory, inputArgument);
  const scale = Number(valueAfter(args, "--scale") ?? "1");
  const outputRoot = resolve(
    invocationDirectory,
    valueAfter(args, "--output-root") ?? "maps",
  );
  const scaleCalibration = valueAfter(args, "--scale-note");
  const translationMeters = vectorAfter(args, "--translate");
  const attackerSpawn = vectorAfter(args, "--attacker-spawn");
  const defenderSpawn = vectorAfter(args, "--defender-spawn");
  const spawnPoints = [
    ...(attackerSpawn
      ? [{ id: "attacker-1", team: "attackers" as const, position: attackerSpawn, yaw: 0 }]
      : []),
    ...(defenderSpawn
      ? [{ id: "defender-1", team: "defenders" as const, position: defenderSpawn, yaw: Math.PI }]
      : []),
  ];
  const result = await buildMap({
    mapName,
    inputPath,
    outputRoot,
    scale,
    ...(scaleCalibration ? { scaleCalibration } : {}),
    ...(translationMeters ? { translationMeters } : {}),
    ...(spawnPoints.length > 0 ? { spawnPoints } : {}),
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        outputDirectory: result.outputDirectory,
        visual: result.visual,
        collision: result.collision,
        scalePlausible: result.metadata.playerScaleReference.plausible,
        scaleWarning: result.metadata.playerScaleReference.warning,
      },
      null,
      2,
    )}\n`,
  );
}
