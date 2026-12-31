import { log, safeError } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { MAX_READ_TRIES, QUEUE } from "@/services/material/constants";

const RETRY_WAIT_MS = 5000;

/** The item's id names the job, so one item is read once however many finishes arrive. */
export async function queueRead(queues: Queues, id: string, waitMs = RETRY_WAIT_MS) {
  try {
    await queues.add(QUEUE, "read", { id }, { jobId: id, attempts: MAX_READ_TRIES, backoff: { type: "fixed", delay: waitMs }, removeOnComplete: true, removeOnFail: true });
    return true;
  } catch (error) {
    log.warn({ materialId: id, error: safeError(error) }, "could not queue a file to read; the sweep will retry");
    return false;
  }
}
