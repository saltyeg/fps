import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = new URL(".", import.meta.url).pathname;

const sourceFiles = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory()
      ? sourceFiles(path)
      : path.endsWith(".ts") && !path.endsWith(".test.ts")
        ? [path]
        : [];
  });

describe("shared package boundary", () => {
  it("contains no Babylon, DOM, websocket, wall-clock, or ambient RNG dependencies", () => {
    const forbidden = [
      "@babylonjs/",
      "document.",
      "window.",
      "WebSocket",
      "Date.now(",
      "Math.random(",
    ];
    for (const file of sourceFiles(sourceRoot)) {
      const source = readFileSync(file, "utf8");
      for (const token of forbidden) expect(source, `${file} contains ${token}`).not.toContain(token);
    }
  });
});
