import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { log, safeError } from "@/core/logger";
import { poolConfig } from "@/core/db/connection";

export function connect(url: string, caFile?: string, max = 10) {
  const adapter = new PrismaPg(
    { ...poolConfig(url, caFile), max, connectionTimeoutMillis: 10_000 },
    // An idle connection dropping must not stop the server.
    { onPoolError: (error) => log.error({ error: safeError(error) }, "database connection lost") },
  );
  const db = new PrismaClient({ adapter });
  return { db, close: () => db.$disconnect() };
}

export type Db = PrismaClient;
