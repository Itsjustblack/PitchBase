import type { Db } from "@/core/db";
import { log, safeError } from "@/core/logger";
import { within } from "@/core/within";
import { ANSWER_MS, NO_DATABASE, STUCK_MS } from "@/services/health/constants";

/** One query answers both questions: can the database be reached, and is an email stuck? */
export async function isHealthy(db: Db) {
  try {
    const where = { status: "waiting" as const, createdAt: { lt: new Date(Date.now() - STUCK_MS) } };
    return (await within(db.email.count({ where }), ANSWER_MS, NO_DATABASE)) === 0;
  } catch (error) {
    log.error({ error: safeError(error) }, "health check could not read the database");
    return false;
  }
}
