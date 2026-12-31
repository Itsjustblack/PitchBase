import { log, safeError } from "@/core/logger";
import type { Queues } from "@/core/queue";
import { MAX_TRIES, QUEUE } from "@/services/sending/constants";

/** The send's id names the job, so it is queued once. A finished or failed job is removed, freeing the name. */
export async function queueSend(queues: Queues, id: string) {
  try {
    await queues.add(QUEUE, "send", { id }, { jobId: id, attempts: MAX_TRIES, backoff: { type: "custom" }, removeOnComplete: true, removeOnFail: true });
    return true;
  } catch (error) {
    log.warn({ emailId: id, error: safeError(error) }, "could not queue an email; the sweep will retry");
    return false;
  }
}
