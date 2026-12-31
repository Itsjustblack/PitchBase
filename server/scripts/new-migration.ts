import { mkdirSync, writeFileSync } from "node:fs";
import { schemaDrift } from "../test/pglite";

// Writes the next migration without any real database.
const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error("Usage: pnpm db:new add_things (small letters, numbers, _)");
  process.exit(1);
}

const sql = await schemaDrift();
if (!sql) {
  console.log("schema.prisma has no changes to migrate.");
  process.exit(0);
}
const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const folder = new URL(`../prisma/migrations/${stamp}_${name}/`, import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("migration.sql", folder), sql);
console.log(`Wrote prisma/migrations/${stamp}_${name}/migration.sql`);
if (sql.includes("CREATE TABLE")) console.log('Add to it, for each new table: ALTER TABLE "name" ENABLE ROW LEVEL SECURITY;');
