import type { Db } from "@/core/db";
import { log, safeError } from "@/core/logger";
import { saveReplies } from "@/core/requests";

const EVERY_MS = 5_000;

/** Starts the timer; returns how to stop it, which saves what is left. */
export function startSavingReplies({ db }: { db: Db }) {
  const save = () => saveReplies(db).catch((error) => log.error({ error: safeError(error) }, "could not save the request counts"));
  const timer = setInterval(() => void save(), EVERY_MS);
  return () => {
    clearInterval(timer);
    return save();
  };
}
