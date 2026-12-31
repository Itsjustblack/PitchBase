import { connect } from "@/core/db";
import { prisma, startPglite } from "./pglite";

/** A fresh in-memory Postgres with the real migrations applied, the same way a deploy does it. */
export async function testDb() {
  const database = await startPglite();
  await prisma(["migrate", "deploy"], { DATABASE_URL: database.url });
  // One connection: PGlite mixes up queries sent over several at once, which fails tests at random.
  const { db, close } = connect(database.url, undefined, 1);
  return {
    db,
    client: database.client,
    close: async () => {
      await close();
      await database.stop();
    },
  };
}
