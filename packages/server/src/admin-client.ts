export {};

const rawArgs = process.argv.slice(2);
const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs;
const port = Number(process.env.ADMIN_PORT ?? 8081);

try {
  const response = await fetch(`http://127.0.0.1:${port}/command`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ args }),
  });
  const result = await response.json() as { ok: boolean; message: string; data?: unknown };
  process.stdout.write(`${result.message}\n`);
  if (result.data !== undefined) process.stdout.write(`${JSON.stringify(result.data, null, 2)}\n`);
  if (!response.ok || !result.ok) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`Admin server unavailable on 127.0.0.1:${port}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
