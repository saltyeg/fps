import { createServer, type Server } from "node:http";
import type { AdminController } from "./admin";

const readBody = async (request: AsyncIterable<unknown>): Promise<string> => {
  let body = "";
  for await (const chunk of request) {
    body += String(chunk);
    if (body.length > 16_384) throw new Error("Admin request is too large");
  }
  return body;
};

export const startAdminServer = (
  controller: AdminController,
  port: number,
): Promise<Server> => new Promise((resolve, reject) => {
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    try {
      const args = request.method === "GET" && request.url === "/status"
        ? ["status"]
        : request.method === "POST" && request.url === "/command"
          ? (JSON.parse(await readBody(request)) as { args?: unknown }).args
          : undefined;
      if (!Array.isArray(args) || args.some((value) => typeof value !== "string")) {
        response.statusCode = 404;
        response.end(JSON.stringify({ ok: false, message: "Not found" }));
        return;
      }
      const result = controller.execute(args);
      response.statusCode = result.ok ? 200 : 400;
      response.end(JSON.stringify(result));
    } catch (error) {
      response.statusCode = 400;
      response.end(JSON.stringify({
        ok: false,
        message: error instanceof Error ? error.message : "Invalid admin request",
      }));
    }
  });
  server.once("error", reject);
  server.listen(port, "127.0.0.1", () => resolve(server));
});
