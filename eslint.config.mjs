import js from "@eslint/js";
import next from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/**", "**/.next/**", "**/next-env.d.ts", "server/src/generated/**", ".claude/**"]),
  { files: ["{server,shared}/**/*.ts"], extends: [js.configs.recommended, tseslint.configs.recommended] },
  {
    // Arguments that start with _ are there for the type only.
    files: ["{server,shared}/**/*.ts"],
    rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }] },
  },
  next.map((config) => ({ ...config, files: ["client/**/*.{ts,tsx,mjs}"] })),
  { files: ["client/**"], settings: { next: { rootDir: "client" }, react: { version: "19" } } },
  // The contracts are one file kept on both sides, so they answer to one set of rules.
  { files: ["client/lib/contracts/**/*.ts"], rules: { "no-control-regex": "error" } },
);
