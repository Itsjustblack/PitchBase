import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** An in-memory Postgres that other programs can connect to. */
export async function startPglite() {
  const client = await PGlite.create();
  const server = new PGLiteSocketServer({ db: client, host: "127.0.0.1", port: 0, maxConnections: 20 });
  await server.start();
  return {
    client,
    url: `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`,
    stop: async () => {
      await server.stop();
      await client.close();
    },
  };
}

export function prisma(args: string[], env: Record<string, string>) {
  return promisify(execFile)("pnpm", ["exec", "prisma", ...args], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, CHECKPOINT_DISABLE: "1", ...env },
  });
}

/** The SQL that would bring the committed migrations up to schema.prisma. */
export async function schemaDrift() {
  const shadow = await startPglite();
  try {
    const { stdout } = await prisma(["migrate", "diff", "--from-migrations", "prisma/migrations", "--to-schema", "prisma/schema.prisma", "--script"], {
      SHADOW_DATABASE_URL: shadow.url,
    });
    return stdout.includes("This is an empty migration") ? "" : stdout;
  } finally {
    await shadow.stop();
  }
}
