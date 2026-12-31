import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Matches the @/* path in tsconfig.json, so tests import the same way src does.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { maxWorkers: 2, testTimeout: 20_000, hookTimeout: 30_000 },
});
