import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";
import { cliUrl } from "./src/core/db/connection";

if (existsSync(".env")) process.loadEnvFile(".env");
const { DATABASE_URL, DATABASE_CA_CERT, SHADOW_DATABASE_URL } = process.env;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // generate needs no database, so no address is fine.
  datasource: {
    url: DATABASE_URL ? cliUrl(DATABASE_URL, DATABASE_CA_CERT) : undefined,
    // Set only by test/shadow.ts, which uses a throwaway database in memory.
    shadowDatabaseUrl: SHADOW_DATABASE_URL,
  },
});
