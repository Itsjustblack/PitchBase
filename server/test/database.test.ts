import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testDb } from "./db";
import { schemaDrift } from "./pglite";

describe("database", () => {
  it("has row security on for every table, Prisma's own included", async () => {
    const { client, close } = await testDb();
    const { rows } = await client.query<{ name: string; secured: boolean }>(`
      select n.nspname || '.' || c.relname as name, c.relrowsecurity as secured
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema')
    `);
    await close();
    expect(rows.map((r) => r.name)).toContain("public.users");
    expect(rows.map((r) => r.name)).toContain("public._prisma_migrations");
    expect(rows.filter((r) => !r.secured).map((r) => r.name)).toEqual([]);
  });

  it("has a migration for everything in schema.prisma", async () => {
    expect(await schemaDrift(), "run pnpm db:new <name>").toBe("");
  });

  it("turns a viewer into a revoked salesperson and leaves everyone else alone", async () => {
    const folder = new URL("../prisma/migrations/", import.meta.url);
    const names = readdirSync(folder).filter((name) => /^\d/.test(name)).sort();
    const removal = names.findIndex((name) => name.endsWith("_two_roles"));
    const client = await PGlite.create();
    const apply = async (list: string[]) => {
      for (const name of list) await client.exec(readFileSync(new URL(`${name}/migration.sql`, folder), "utf8"));
    };
    await apply(names.slice(0, removal));
    await client.exec(`insert into users (id, email, role, status) values
      (gen_random_uuid(), 'joined@x.co', 'viewer', 'joined'),
      (gen_random_uuid(), 'invited@x.co', 'viewer', 'invited'),
      (gen_random_uuid(), 'boss@x.co', 'admin', 'joined'),
      (gen_random_uuid(), 'seller@x.co', 'salesperson', 'joined')`);
    await apply(names.slice(removal));
    const { rows } = await client.query("select email, role, status from users order by email");
    await client.close();
    expect(rows).toEqual([
      { email: "boss@x.co", role: "admin", status: "joined" },
      { email: "invited@x.co", role: "salesperson", status: "revoked" },
      { email: "joined@x.co", role: "salesperson", status: "revoked" },
      { email: "seller@x.co", role: "salesperson", status: "joined" },
    ]);
  });
});
