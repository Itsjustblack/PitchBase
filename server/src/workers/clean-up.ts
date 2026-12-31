import type { Db } from "@/core/db";
import type { Files } from "@/core/integrations/files";
import { log, safeError } from "@/core/logger";
import { cleanUp } from "@/services/material/clean-up";

const EVERY_MS = 5 * 60_000;

/** Starts the timer; returns how to stop it. */
export function startCleanup(deps: { db: Db; files: Files }) {
  const run = () => void cleanUp(deps).catch((error) => log.error({ error: safeError(error) }, "clean-up failed"));
  run();
  const timer = setInterval(run, EVERY_MS);
  return () => clearInterval(timer);
}
