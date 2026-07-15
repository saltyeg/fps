import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/**/src/**/*.test.ts",
      "tools/**/src/**/*.test.ts",
      "integration/**/*.test.ts",
    ],
    environment: "node",
    coverage: {
      reporter: ["text", "html"]
    }
  }
});
