import { readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseMapAuthoring } from "../shared/src/map-authoring.ts";
import { defineConfig, type Plugin } from "vite";

const mapsRoot = fileURLToPath(new URL("../../maps/", import.meta.url));

const readJsonBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 1_000_000) throw new Error("Map authoring payload exceeds 1 MB");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const mapEditorPlugin = (): Plugin => ({
  name: "fps-map-editor",
  configureServer(server) {
    server.middlewares.use("/__map-editor/save", async (request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.method !== "POST") {
        response.statusCode = 405;
        response.end(JSON.stringify({ error: "POST required" }));
        return;
      }
      try {
        const authoring = parseMapAuthoring(await readJsonBody(request));
        if (!/^[a-z0-9][a-z0-9-]*$/.test(authoring.mapName)) {
          throw new Error("Unsafe map name");
        }
        const directory = join(mapsRoot, authoring.mapName);
        const metadataPath = join(directory, "meta.json");
        const metadata = JSON.parse(await readFile(metadataPath, "utf8")) as Record<
          string,
          unknown
        >;
        if (metadata.mapName !== authoring.mapName) {
          throw new Error("Runtime metadata map name does not match authoring payload");
        }
        const { buyZones: _obsoleteBuyZones, ...currentMetadata } = metadata;
        const nextMetadata = {
          ...currentMetadata,
          schemaVersion: authoring.schemaVersion,
          spawnPoints: authoring.spawnPoints,
          bombSites: authoring.bombSites,
          ropes: authoring.ropes,
        };
        const authoringPath = join(directory, "authoring.json");
        const authoringTemporary = `${authoringPath}.tmp`;
        const metadataTemporary = `${metadataPath}.tmp`;
        await writeFile(authoringTemporary, `${JSON.stringify(authoring, null, 2)}\n`);
        await writeFile(metadataTemporary, `${JSON.stringify(nextMetadata, null, 2)}\n`);
        await rename(authoringTemporary, authoringPath);
        await rename(metadataTemporary, metadataPath);
        response.statusCode = 200;
        response.end(JSON.stringify({ saved: true, mapName: authoring.mapName }));
      } catch (error) {
        response.statusCode = 400;
        response.end(
          JSON.stringify({ error: error instanceof Error ? error.message : "Save failed" }),
        );
      }
    });
  },
});

export default defineConfig({
  publicDir: "../../maps",
  plugins: [mapEditorPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
});
